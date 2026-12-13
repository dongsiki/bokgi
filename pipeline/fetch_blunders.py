"""Build a static blunder dataset from Chess.com or annotated PGN."""
from __future__ import annotations

import argparse
import hashlib
import io
import json
import os
import re
import shutil
import sys
import tempfile
import time
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from pathlib import Path
from queue import Queue
from urllib.error import HTTPError, URLError
from urllib.parse import urlsplit
from urllib.request import Request, urlopen

import chess
import chess.engine
import chess.pgn

ROOT = Path(__file__).resolve().parents[1]
API = "https://api.chess.com/pub/player"
DEFAULT_USERNAME = None
TIME_CLASSES = {"rapid", "blitz", "classical", "daily", "bullet"}
USERNAME = re.compile(r"[a-zA-Z0-9_-]{3,25}")
MATE_CP = 10_000
MATERIAL = {chess.PAWN: 1, chess.KNIGHT: 3, chess.BISHOP: 3, chess.ROOK: 5, chess.QUEEN: 9}


@dataclass
class GameInput:
    game: chess.pgn.Game
    game_url: str | None
    played_at: str | None
    time_class: str
    aliases: tuple[str, ...]


@dataclass
class Review:
    score: chess.engine.PovScore
    line: list[chess.Move]


def fetch_json(url: str, agent: str) -> dict:
    request = Request(url, headers={"User-Agent": agent, "Accept": "application/json"})
    for attempt in range(3):
        try:
            with urlopen(request, timeout=30) as response:
                data = json.load(response)
                if not isinstance(data, dict):
                    raise ValueError(f"Expected a JSON object at {url}")
                return data
        except HTTPError as error:
            if error.code not in {429, 500, 502, 503, 504} or attempt == 2:
                raise
            try:
                delay = int(error.headers.get("Retry-After", "0"))
            except ValueError:
                delay = 0
            time.sleep(max(2 ** attempt, min(delay, 60)))
        except (URLError, TimeoutError):
            if attempt == 2:
                raise
            time.sleep(2 ** attempt)
    raise RuntimeError("Chess.com request retry loop exhausted")


def canonical_url(value: str | None) -> str | None:
    """Identify the same game across query strings, slash and www variations."""
    if not value:
        return None
    url = urlsplit(value)
    if url.scheme not in {"https", "http"} or not url.hostname or url.username or url.password:
        return None
    host = url.hostname.lower().removeprefix("www.")
    return f"https://{host}{url.path.rstrip('/')}"


def utc_iso(value: datetime) -> str:
    return value.astimezone(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")


def game_timestamp(headers: chess.pgn.Headers) -> str | None:
    day = headers.get("UTCDate") or headers.get("Date", "")
    moment = headers.get("UTCTime", "00:00:00")
    try:
        return utc_iso(datetime.strptime(f"{day} {moment}", "%Y.%m.%d %H:%M:%S").replace(tzinfo=timezone.utc))
    except ValueError:
        return None


def infer_time_class(headers: chess.pgn.Headers) -> str:
    explicit = headers.get("TimeClass", "").lower()
    if explicit in TIME_CLASSES or explicit in {"bullet", "daily"}:
        return explicit
    event = headers.get("Event", "").lower()
    if "classical" in event:
        return "classical"
    for kind in ("rapid", "blitz", "bullet", "daily"):
        if kind in event:
            return kind
    try:
        control = chess.pgn.parse_time_control(headers.get("TimeControl", ""))
        name = control.type.name.lower()
        return "classical" if name == "standard" else name
    except ValueError:
        return "unknown"


def input_game(game, url=None, uuid=None, played_at=None, time_class=None) -> GameInput:
    headers = game.headers
    game_url = canonical_url(url or headers.get("Link") or headers.get("Site"))
    aliases = []
    if game_url:
        aliases.append(f"url:{game_url}")
    if uuid:
        aliases.append(f"uuid:{str(uuid).lower()}")
    if not aliases:
        parts = [headers.get(key, "") for key in ("White", "Black", "UTCDate", "Date", "Event", "Round")]
        parts.extend([game.board().fen(), *(move.uci() for move in game.mainline_moves())])
        aliases.append("pgn:" + hashlib.sha256("\0".join(parts).encode()).hexdigest())
    return GameInput(game, game_url, played_at or game_timestamp(headers),
                     time_class or infer_time_class(headers), tuple(aliases))


def month_start_before(now: datetime, months: int) -> datetime:
    month_index = now.year * 12 + now.month - months
    year, month = divmod(month_index, 12)
    return datetime(year, month + 1, 1, tzinfo=timezone.utc)


def chesscom_time_class(row):
    kind = row.get("time_class")
    control = re.fullmatch(r"(\d+)(?:\+(\d+))?", row.get("time_control") or "")
    if kind == "rapid" and control:
        base, increment = (int(part or 0) for part in control.groups())
        if base + 60 * increment >= 3600:
            return "classical"
    return kind


def chesscom_games(username, cutoff, classes, agent):
    root = f"{API}/{username}/games"
    archives = fetch_json(f"{root}/archives", agent)["archives"]
    archives = [url for url in archives
                if re.fullmatch(re.escape(root) + r"/\d{4}/(?:0[1-9]|1[0-2])", url, re.IGNORECASE)
                and (cutoff is None or url[-7:] >= cutoff.strftime("%Y/%m"))]
    for archive in sorted(set(archives), reverse=True):
        rows = fetch_json(archive, agent)["games"]
        for row in sorted(rows, key=lambda item: item.get("end_time") or 0, reverse=True):
            time_class = chesscom_time_class(row)
            if row.get("rules") != "chess" or time_class not in classes or not row.get("pgn"):
                continue
            end = datetime.fromtimestamp(row.get("end_time") or 0, tz=timezone.utc)
            if cutoff is not None and end < cutoff:
                continue
            game = chess.pgn.read_game(io.StringIO(row["pgn"]))
            if game:
                yield input_game(game, row.get("url"), row.get("uuid"), utc_iso(end), time_class)


def pgn_games(path: Path):
    with path.open(encoding="utf-8-sig") as file:
        while (game := chess.pgn.read_game(file)) is not None:
            yield input_game(game)


def phase_for(board: chess.Board) -> str:
    nonpawn_material = sum(len(board.pieces(piece, color)) * value
                           for color in chess.COLORS for piece, value in MATERIAL.items()
                           if piece != chess.PAWN)
    if nonpawn_material <= 22:
        return "endgame"
    if board.fullmove_number <= 12:
        return "opening"
    return "middlegame"


def cp(score: chess.engine.Score) -> int:
    value = score.score(mate_score=MATE_CP)
    assert value is not None
    return value


def material_gain(board, line, color):
    total = 0
    replay = board.copy(stack=False)
    for move in line[:4]:
        piece = replay.piece_type_at(move.to_square)
        value = 1 if replay.is_en_passant(move) else MATERIAL.get(piece, 0)
        if move.promotion:
            value += MATERIAL[move.promotion] - 1
        total += value if replay.turn == color else -value
        replay.push(move)
    return total


def motif_for(board, after, best, refutation, before_score, after_score, phase):
    if before_score.is_mate() and cp(before_score) > 0 and not (after_score.is_mate() and cp(after_score) > 0):
        return "missed_mate"
    if after_score.is_mate() and cp(after_score) < 0 and phase != "endgame":
        return "king_safety"
    if phase == "endgame":
        return "endgame_mistake"
    reply = refutation[0] if refutation else None
    if reply and after.is_capture(reply) and material_gain(after, refutation, after.turn) >= 3:
        return "hanging_piece"
    if material_gain(board, best, board.turn) >= 2 or material_gain(after, refutation, after.turn) >= 2:
        return "missed_tactic"
    return "positional_blunder"


def opening_for(headers):
    name = headers.get("Opening") or ""
    if not name and headers.get("ECOUrl"):
        slug = urlsplit(headers["ECOUrl"]).path.rstrip("/").split("/")[-1]
        name = re.split(r"-\d+\.", slug)[0].replace("-", " ")
    return headers.get("ECO", ""), name or "Unknown"


def continuation(node):
    return list(node.mainline_moves())


def annotated_reviews(node, played):
    """PGN exports may carry White-POV [%eval] and an analyzed sibling variation."""
    if len(node.variations) < 2:
        return None, None
    alternative = node.variations[1]
    before_eval = alternative.eval() or node.eval()
    after_eval = played.eval()
    if not before_eval or not after_eval:
        return None, None
    refutation = re.search(r"\[%refutation ([a-h1-8qrbn ]+)\]", played.comment)
    refutation_line = []
    if refutation:
        board = played.board()
        for uci in refutation.group(1).split():
            move = board.parse_uci(uci)
            refutation_line.append(move)
            board.push(move)
    return (Review(before_eval, [alternative.move, *continuation(alternative)]),
            Review(after_eval, refutation_line))


def engine_review(engine, board, depth, game_token):
    outcome = board.outcome()
    if outcome:
        relative = chess.engine.Mate(0) if outcome.winner is not None else chess.engine.Cp(0)
        return Review(chess.engine.PovScore(relative, board.turn), [])
    info = engine.analyse(board, chess.engine.Limit(depth=depth), game=game_token)
    return Review(info["score"], info.get("pv", []))


def extract(item, username, threshold, cutoff_cp, pv_plies, engine=None, depth=15):
    headers = item.game.headers
    if item.game.errors or item.game.board().uci_variant != "chess" or item.game.board().chess960:
        raise ValueError(f"Invalid PGN or unsupported chess variant for {item.aliases[0]}")
    players = {chess.WHITE: headers.get("White", "?"), chess.BLACK: headers.get("Black", "?")}
    if username and username not in {name.lower() for name in players.values()}:
        raise ValueError(f"PGN does not contain {username} for {item.aliases[0]}")
    board = item.game.board()
    opening_eco, opening_name = opening_for(headers)
    last_review = None
    puzzles = []
    for node in item.game.mainline():
        color = board.turn
        move = node.move
        after = board.copy()
        after.push(move)
        after_review = None
        if not username or players[color].lower() == username:
            if engine:
                before_review = last_review or engine_review(engine, board, depth, item.game)
                after_review = engine_review(engine, after, depth, item.game)
            else:
                before_review, after_review = annotated_reviews(node.parent, node)
            if before_review and after_review and before_review.line:
                before_score = before_review.score.pov(color)
                after_score = after_review.score.pov(color)
                before_cp, after_cp = cp(before_score), cp(after_score)
                was_playable = (before_cp > 0 if before_score.is_mate() else abs(before_cp) <= cutoff_cp)
                mate_swing = ((before_score.is_mate() and before_cp > 0 and not (after_score.is_mate() and after_cp > 0))
                              or (after_score.is_mate() and after_cp < 0 and not before_score.is_mate()))
                loss = before_cp - after_cp
                pv = before_review.line[:pv_plies]
                if was_playable and pv[0] != move and (mate_swing or loss >= threshold):
                    phase = phase_for(board)
                    refutation = after_review.line[:pv_plies]
                    key = f"{item.aliases[0]}:{board.ply()}:{'w' if color else 'b'}"
                    puzzles.append({
                        "id": hashlib.sha256(key.encode()).hexdigest()[:24],
                        "gameUrl": item.game_url, "playedAt": item.played_at, "timeClass": item.time_class,
                        "playerColor": "w" if color else "b", "opponent": players[not color],
                        "openingEco": opening_eco, "openingName": opening_name, "fen": board.fen(),
                        "blunderMoveUci": move.uci(), "blunderMoveSan": board.san(move),
                        "bestMoveUci": pv[0].uci(), "bestMoveSan": board.san(pv[0]),
                        "pvLineUci": [step.uci() for step in pv],
                        "refutationLineUci": [step.uci() for step in refutation],
                        "evalBeforeCp": before_cp, "evalAfterCp": after_cp, "cpLoss": loss,
                        "evalBeforeMate": before_score.mate(), "evalAfterMate": after_score.mate(),
                        "phase": phase, "motif": motif_for(board, after, pv, refutation, before_score, after_score, phase),
                    })
        board = after
        last_review = after_review
    return puzzles


def average_cp_loss(values):
    return int(sum(values) / len(values) + 0.5)


def summarize(puzzles, source, username, processed):
    phases = defaultdict(list)
    openings = defaultdict(list)
    for puzzle in puzzles:
        if puzzle.get("evalBeforeMate") is not None or puzzle.get("evalAfterMate") is not None:
            continue
        phases[puzzle["phase"]].append(puzzle["cpLoss"])
        openings[puzzle["openingName"]].append(puzzle["cpLoss"])
    opening_totals = [{"name": name, "averageCpLoss": average_cp_loss(values), "count": len(values)}
                      for name, values in openings.items()]
    return {
        "schemaVersion": 1, "source": source, "username": username, "puzzleCount": len(puzzles),
        "gamesProcessed": len(processed), "processedGames": processed,
        "phaseAverages": {key: average_cp_loss(values) for key, values in sorted(phases.items())},
        "motifCounts": dict(sorted(Counter(puzzle["motif"] for puzzle in puzzles).items())),
        "worstOpenings": sorted(opening_totals, key=lambda row: (-row["averageCpLoss"], row["name"])),
    }


def read_json(path, default):
    return json.loads(path.read_text(encoding="utf-8")) if path.exists() else default


def write_json(path, value):
    serialized = json.dumps(value, ensure_ascii=False, indent=2) + "\n"
    if path.exists() and path.read_bytes() == serialized.encode("utf-8"):
        return
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as stream:
        name = stream.name
        stream.write(serialized.encode("utf-8"))
    try:
        os.replace(name, path)
    finally:
        Path(name).unlink(missing_ok=True)


def positive(raw):
    value = int(raw)
    if value < 1:
        raise argparse.ArgumentTypeError("must be a positive integer")
    return value


def parse_args(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    source = parser.add_mutually_exclusive_group()
    source.add_argument("--sample", action="store_true", help="rebuild the 12 analyzed demo positions offline")
    source.add_argument("--from-pgn", type=Path, help="read local PGN; annotated variations work without Stockfish")
    parser.add_argument("--username", help="Chess.com username (or set CHESSCOM_USERNAME)")
    parser.add_argument("--stockfish", default=os.getenv("STOCKFISH_PATH"), help="path to a local UCI engine")
    window = parser.add_mutually_exclusive_group()
    window.add_argument("--days", type=positive, help="rolling lookback in days (default 30)")
    window.add_argument("--months", type=positive, help="current and previous N-1 calendar months in UTC")
    window.add_argument("--all", dest="all_games", action="store_true", help="fetch all archives with no date or game-count limit")
    parser.add_argument("--time-classes", default="rapid,blitz,classical,daily,bullet")
    parser.add_argument("--depth", type=positive, default=15)
    parser.add_argument("--cp-loss", type=positive, default=180)
    parser.add_argument("--before-cap-cp", type=positive, default=700)
    parser.add_argument("--pv-plies", type=int, choices=(3, 4, 5), default=5)
    parser.add_argument("--max-games", type=positive, default=30, help="limit newly analyzed Chess.com games per run")
    parser.add_argument("--workers", type=positive, default=1, help="parallel Stockfish worker processes")
    parser.add_argument("--user-agent", default=os.getenv("CHESSCOM_USER_AGENT"), help="PubAPI identifying User-Agent")
    parser.add_argument("--output-dir", type=Path, default=ROOT / "docs/data")
    args = parser.parse_args(argv)
    if args.sample:
        args.username = None
    elif not args.from_pgn and not args.username:
        args.username = os.getenv("CHESSCOM_USERNAME") or DEFAULT_USERNAME
        if not args.username:
            parser.error("--username or CHESSCOM_USERNAME is required unless --sample or --from-pgn is used")
    if args.username:
        args.username = args.username.strip().lower()
        if not USERNAME.fullmatch(args.username):
            parser.error("invalid Chess.com username")
    args.classes = {kind.strip().lower() for kind in args.time_classes.split(",")}
    if not args.classes or args.classes - TIME_CLASSES:
        parser.error("--time-classes accepts rapid, blitz, classical, daily and bullet")
    return args


def run(args):
    source = "demo" if args.sample else "pgn" if args.from_pgn else "chesscom"
    network = source == "chesscom"
    puzzles_path, stats_path = (args.output_dir / name for name in ("puzzles.json", "stats.json"))
    previous = read_json(stats_path, {}) if network else {}
    same_source = network and previous.get("source") == source and previous.get("username") == args.username
    existing = read_json(puzzles_path, []) if same_source else []
    processed = list(previous.get("processedGames", [])) if same_source and puzzles_path.exists() else []
    seen = {alias for game in processed for alias in game}
    puzzles = {puzzle["id"]: puzzle for puzzle in existing}
    engine_path = None if args.sample else args.stockfish
    if network and not engine_path:
        engine_path = shutil.which("stockfish")
        if not engine_path:
            raise ValueError("Stockfish not found. Pass --stockfish or set STOCKFISH_PATH.")
    if network:
        now = datetime.now(timezone.utc)
        all_games = bool(getattr(args, "all_games", False))
        cutoff = None if all_games else (month_start_before(now, args.months) if args.months else now - timedelta(days=args.days or 30))
        agent = args.user_agent or f"ChessBlunderTrainer/1.0 (Chess.com username: {args.username})"
        games = chesscom_games(args.username, cutoff, args.classes, agent)
    else:
        all_games = False
        games = pgn_games(ROOT / "pipeline/demo.pgn" if args.sample else args.from_pgn)
    workers = max(1, getattr(args, "workers", 1))
    analyzed = 0
    if engine_path and workers > 1:
        pending = []
        limit = None if (not network or all_games) else args.max_games
        for item in games:
            if seen.intersection(item.aliases):
                for aliases in processed:
                    if set(aliases).intersection(item.aliases):
                        aliases[:] = sorted(set(aliases).union(item.aliases))
                        break
                seen.update(item.aliases)
                continue
            pending.append(item)
            seen.update(item.aliases)
            if limit is not None and len(pending) >= limit:
                break
        if pending:
            pool_size = min(workers, len(pending))
            engines = [chess.engine.SimpleEngine.popen_uci(engine_path) for _ in range(pool_size)]
            engine_queue: Queue = Queue()
            try:
                for eng in engines:
                    eng.configure({key: value for key, value in {"Threads": 1, "Hash": 64}.items() if key in eng.options})
                    engine_queue.put(eng)

                def analyze_one(entry):
                    idx, item = entry
                    eng = engine_queue.get()
                    try:
                        records = extract(item, args.username, args.cp_loss, args.before_cap_cp, args.pv_plies, eng, args.depth)
                        return item, records, None
                    except ValueError as error:
                        return item, None, error
                    finally:
                        engine_queue.put(eng)

                with ThreadPoolExecutor(max_workers=pool_size) as executor:
                    for done, (item, records, error) in enumerate(executor.map(analyze_one, enumerate(pending, 1)), 1):
                        if error is not None:
                            if not network:
                                raise error
                            print(f"Skipping game: {error}", file=sys.stderr)
                            continue
                        puzzles.update((record["id"], record) for record in records)
                        processed.append(list(item.aliases))
                        analyzed += 1
                        if done % 10 == 0 or done == len(pending):
                            print(f"[{done}/{len(pending)}] analyzed={analyzed} puzzles={len(puzzles)}", file=sys.stderr)
            finally:
                for eng in engines:
                    eng.quit()
    else:
        engine = chess.engine.SimpleEngine.popen_uci(engine_path) if engine_path else None
        try:
            if engine:
                engine.configure({key: value for key, value in {"Threads": 1, "Hash": 64}.items() if key in engine.options})
            for item in games:
                if seen.intersection(item.aliases):
                    # Keep new aliases from a duplicate so either key can identify the game later.
                    for aliases in processed:
                        if set(aliases).intersection(item.aliases):
                            aliases[:] = sorted(set(aliases).union(item.aliases))
                            break
                    seen.update(item.aliases)
                    continue
                try:
                    records = extract(item, args.username, args.cp_loss, args.before_cap_cp, args.pv_plies, engine, args.depth)
                except ValueError as error:
                    if not network:
                        raise
                    print(f"Skipping game: {error}", file=sys.stderr)
                    continue
                puzzles.update((record["id"], record) for record in records)
                processed.append(list(item.aliases))
                seen.update(item.aliases)
                analyzed += 1
                if network and not all_games and analyzed >= args.max_games:
                    break
        finally:
            if engine:
                engine.quit()
    if not network and not engine and not puzzles:
        raise ValueError("No qualifying annotated position found. Add [%eval] and a best-move PGN variation, or pass --stockfish.")
    ordered = (list(puzzles.values()) if args.sample else
               sorted(puzzles.values(), key=lambda puzzle: (puzzle["playedAt"] or "", puzzle["id"]), reverse=True))
    write_json(puzzles_path, ordered)
    write_json(stats_path, summarize(ordered, source, args.username, processed))
    print(f"{analyzed} new game(s); {len(ordered)} puzzles; output {args.output_dir}")


def main(argv=None):
    args = parse_args(argv)
    try:
        run(args)
    except (OSError, ValueError, TypeError, KeyError, chess.engine.EngineError) as error:
        print(f"Extraction failed: {error}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
