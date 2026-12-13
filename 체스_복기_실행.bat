@echo off
title Chess Blunder Trainer
node "%~dp0serve_trainer.mjs" --open
if errorlevel 1 pause
