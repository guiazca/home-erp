#!/usr/bin/env bash
# second seed (generic, bradesco) + card/benefit months that include positive lines
cd "$(dirname "$0")/.."
SESSION_NAME=-a2 node harness/scenarioA.mjs http://127.0.0.1:3343 4242 generic
SESSION_NAME=-a2 node harness/scenarioA.mjs http://127.0.0.1:3343 4242 bradesco
SESSION_NAME=-a2 CREDITS=1 node harness/scenarioA.mjs http://127.0.0.1:3343 99 card
SESSION_NAME=-a2 CREDITS=1 node harness/scenarioA.mjs http://127.0.0.1:3343 99 benefit
echo RUNA2_DONE
