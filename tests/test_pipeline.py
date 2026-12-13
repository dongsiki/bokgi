import argparse
import io
import json
import os
import subprocess
import sys
import tempfile
import unittest
from datetime import datetime, timezone
from pathlib import Path
from unittest.mock import patch

import chess
import chess.engine
import chess.pgn

from pipeline import fetch_blunders as pipe


def options(directory, **changes):
    defaults = dict(
        output_dir=directory, sample=False, from_pgn=None, username="example_player",
        stockfish=None, days=30, months=None, classes={"blitz", "rapid", "classical"},
        user_agent="TestChessBlunderTrainer/1.0", max_games=5, depth=12,
        cp_loss=180, before_cap_cp=700, pv_plies=5,
    )
    return argparse.Namespace(**{**defaults, **changes})


class PipelineTests(unittest.TestCase):
    def setUp(self):
        scratch = pipe.ROOT / ".work"
        scratch.mkdir(exist_ok=True)
        self.temp = tempfile.TemporaryDirectory(dir=scratch)
        self.addCleanup(self.temp.cleanup)
        self.output = Path(self.temp.name)

    def test_command_help_works_with_korean_windows_console_encoding(self):
        command = [sys.executable, str(pipe.ROOT / "pipeline/fetch_blunders.py"), "--help"]
        result = subprocess.run(command, capture_output=True, env={**os.environ, "PYTHONIOENCODING": "cp949"})
        self.assertEqual(result.returncode, 0, result.stderr.decode("cp949", errors="replace"))
        self.assertIn(b"--sample", result.stdout)
        self.assertIn(b"--from-pgn", result.stdout)

    def test_demo_pgn_has_12_legal_positions_and_verified_output(self):
        pipe.run(options(self.output, sample=True, username=None))
        actual = json.loads((self.output / "puzzles.json").read_text(encoding="utf-8"))
        self.assertEqual(len(actual), 12)
        self.assertEqual(len({item["id"] for item in actual}), 12)
        for item in actual:
            with self.subTest(id=item["id"]):
                board = chess.Board(item["fen"])
                self.assertTrue(board.is_valid())
                played = board.copy()
                blunder = played.parse_uci(item["blunderMoveUci"])
                self.assertEqual(played.san(blunder), item["blunderMoveSan"])
                played.push(blunder)
                for move in item["refutationLineUci"]:
                    played.push_uci(move)
                self.assertEqual(item["pvLineUci"][0], item["bestMoveUci"])
                self.assertEqual(board.san(board.parse_uci(item["bestMoveUci"])), item["bestMoveSan"])
                for move in item["pvLineUci"]:
                    board.push_uci(move)
                self.assertEqual(item["cpLoss"], item["evalBeforeCp"] - item["evalAfterCp"])
        shipped = pipe.read_json(pipe.ROOT / "docs/data/stats.json", {})
        if shipped.get("source") == "demo":
            self.assertEqual(actual, pipe.read_json(pipe.ROOT / "docs/data/puzzles.json", []))

    def test_from_pgn_works_without_an_engine(self):
        args = options(self.output, from_pgn=pipe.ROOT / "pipeline/demo.pgn", username=None)
        pipe.run(args)
        stats = pipe.read_json(self.output / "stats.json", {})
        self.assertEqual(stats["gamesProcessed"], 12)
        self.assertEqual(stats["puzzleCount"], 12)
        self.assertEqual(stats["source"], "pgn")

    def test_unannotated_pgn_clearly_requests_an_engine(self):
        path = self.output / "raw.pgn"
        path.write_text("1. e4 e5 2. Nf3 Nc6 *", encoding="utf-8")
        with self.assertRaisesRegex(ValueError, "No qualifying annotated position"):
            pipe.run(options(self.output, from_pgn=path, username=None))
        self.assertFalse((self.output / "puzzles.json").exists())

    def test_mate_swing_and_black_pov(self):
        puzzle = list(pipe.pgn_games(pipe.ROOT / "pipeline/demo.pgn"))[1]
        records = pipe.extract(puzzle, None, 180, 700, 5)
        self.assertEqual(len(records), 1)
        self.assertEqual(records[0]["playerColor"], "b")
        self.assertLess(records[0]["evalAfterMate"], 0)
        self.assertEqual(records[0]["motif"], "king_safety")

    def test_missed_mate_is_kept_even_with_encoded_mate_scores_above_cap(self):
        board = chess.Board("7k/5Q2/6K1/8/8/8/8/8 w - - 0 1")
        game = chess.pgn.Game()
        game.setup(board)
        game.add_main_variation(board.parse_san("Qe7")).set_eval(chess.engine.PovScore(chess.engine.Cp(0), chess.WHITE))
        game.add_variation(board.parse_san("Qg7#")).set_eval(chess.engine.PovScore(chess.engine.Mate(1), chess.WHITE))
        rows = pipe.extract(pipe.input_game(game), None, 180, 700, 5)
        self.assertEqual(rows[0]["evalBeforeMate"], 1)
        self.assertEqual(rows[0]["motif"], "missed_mate")

    def test_large_already_decided_positions_are_filtered(self):
        item = next(pipe.pgn_games(pipe.ROOT / "pipeline/demo.pgn"))
        alt = item.game.variations[1]
        alt.set_eval(chess.engine.PovScore(chess.engine.Cp(900), chess.WHITE))
        self.assertEqual(pipe.extract(item, None, 180, 700, 5), [])

    def test_short_windows_classical_normalization_and_month_math(self):
        cutoff = datetime(2026, 1, 15, tzinfo=timezone.utc)
        self.assertEqual(pipe.month_start_before(cutoff, 3).strftime("%Y/%m/%d"), "2025/11/01")
        self.assertEqual(pipe.chesscom_time_class({"time_class": "rapid", "time_control": "2700+15"}), "classical")
        self.assertEqual(pipe.chesscom_time_class({"time_class": "rapid", "time_control": "900+10"}), "rapid")
        self.assertEqual(pipe.canonical_url("https://www.chess.com/game/live/23/?ref=abc#4"),
                         "https://chess.com/game/live/23")

    def test_api_fetch_filters_archives_games_and_supplies_user_agent(self):
        now = datetime(2026, 2, 10, tzinfo=timezone.utc)
        root = pipe.API + "/example/games"
        pgn = '[White "Example"]\n[Black "Opponent"]\n\n1. e4 e5 *'
        result = {"games": [
            {"uuid": "A1", "url": "https://www.chess.com/game/live/1", "end_time": int(now.timestamp()),
             "rules": "chess", "time_class": "rapid", "time_control": "3600", "pgn": pgn},
            {"end_time": int(now.timestamp()), "rules": "chess960", "time_class": "rapid", "pgn": pgn},
            {"end_time": int(now.timestamp()) - 5, "rules": "chess", "time_class": "daily", "pgn": pgn},
        ]}
        archives = {"archives": [root + "/2026/01", root + "/2026/02", "https://example.org/2026/02"]}
        with patch.object(pipe, "fetch_json", side_effect=[archives, result]) as fetch:
            games = list(pipe.chesscom_games("example", now, {"classical"}, "Agent/1.0"))
        self.assertEqual([call.args for call in fetch.call_args_list], [
            (root + "/archives", "Agent/1.0"), (root + "/2026/02", "Agent/1.0"),
        ])
        self.assertEqual(games[0].aliases, ("url:https://chess.com/game/live/1", "uuid:a1"))
        self.assertEqual(games[0].time_class, "classical")

    def test_dedup_by_url_and_uuid_even_for_games_without_puzzles(self):
        game = chess.pgn.read_game(io.StringIO('[White "example_player"]\n\n1. e4 *'))
        first = pipe.input_game(game, "https://www.chess.com/game/live/1", "U1")
        by_uuid = pipe.input_game(game, "https://www.chess.com/game/live/9", "U1")
        by_url = pipe.input_game(game, "https://chess.com/game/live/1/?foo=bar", "Z8")
        args = options(self.output, stockfish="stub")
        with (
            patch.object(pipe, "chesscom_games", side_effect=[[first], [by_uuid, by_url], [first]]),
            patch.object(pipe.chess.engine.SimpleEngine, "popen_uci"),
            patch.object(pipe, "extract", return_value=[]) as extract,
        ):
            pipe.run(args)
            pipe.run(args)
            before = (self.output / "stats.json").read_bytes()
            pipe.run(args)
        self.assertEqual(extract.call_count, 1)
        self.assertEqual(before, (self.output / "stats.json").read_bytes())
        stats = json.loads(before)
        self.assertEqual(stats["gamesProcessed"], 1)
        self.assertEqual(len(stats["processedGames"][0]), 4)

    def test_mate_placeholder_numbers_are_excluded_from_cp_means(self):
        regular = dict(phase="opening", motif="missed_tactic", openingName="Italian Game", cpLoss=248)
        mate = dict(regular, cpLoss=10000, evalAfterMate=-2, motif="king_safety")
        result = pipe.summarize([regular, dict(regular, cpLoss=249), mate], "demo", None, [])
        self.assertEqual(result["phaseAverages"], {"opening": 249})
        self.assertEqual(result["worstOpenings"][0]["count"], 2)
        self.assertEqual(result["motifCounts"]["king_safety"], 1)

    def test_adding_puzzle_file_does_not_hide_missing_stats(self):
        args = options(self.output, stockfish="stub")
        self.output.mkdir(exist_ok=True)
        (self.output / "puzzles.json").write_text("[]", encoding="utf-8")
        with (
            patch.object(pipe, "chesscom_games", return_value=[]),
            patch.object(pipe.chess.engine.SimpleEngine, "popen_uci"),
        ):
            pipe.run(args)
        self.assertEqual(pipe.read_json(self.output / "stats.json", {})["username"], "example_player")

    def test_all_flag_includes_daily_and_older_archives(self):
        root = pipe.API + "/example/games"
        pgn = '[White "Example"]\n[Black "Opponent"]\n\n1. e4 e5 *'
        old = {"games": [{"uuid": "D1", "url": "https://www.chess.com/game/daily/5", "end_time": 1700000000,
                          "rules": "chess", "time_class": "daily", "pgn": pgn}]}
        archives = {"archives": [root + "/2023/11"]}
        with patch.object(pipe, "fetch_json", side_effect=[archives, old]):
            games = list(pipe.chesscom_games("example", None, {"daily"}, "Agent/1.0"))
        self.assertEqual(len(games), 1)
        self.assertEqual(games[0].time_class, "daily")
        parsed = pipe.parse_args(["--username", "example_player", "--all", "--time-classes", "rapid,daily", "--workers", "4"])
        self.assertTrue(parsed.all_games)
        self.assertEqual(parsed.classes, {"rapid", "daily"})
        self.assertEqual(parsed.workers, 4)

    def test_parallel_workers_path_extracts_and_deduplicates(self):
        g1 = chess.pgn.read_game(io.StringIO('[White "example_player"]\n\n1. e4 *'))
        g2 = chess.pgn.read_game(io.StringIO('[White "example_player"]\n\n1. d4 *'))
        first = pipe.input_game(g1, "https://www.chess.com/game/live/1", "U1")
        dup = pipe.input_game(g1, "https://www.chess.com/game/live/1", "U1")
        second = pipe.input_game(g2, "https://www.chess.com/game/live/2", "U2")
        args = options(self.output, stockfish="stub", workers=2, all_games=True)
        with (
            patch.object(pipe, "chesscom_games", return_value=[first, dup, second]),
            patch.object(pipe.chess.engine.SimpleEngine, "popen_uci"),
            patch.object(pipe, "extract", return_value=[]) as extract,
        ):
            pipe.run(args)
        self.assertEqual(extract.call_count, 2)
        self.assertEqual(pipe.read_json(self.output / "stats.json", {})["gamesProcessed"], 2)
