#!/usr/bin/env bash
# linux/amd64 images, built on an arm64 Mac (EMULATION). One at a time.
A=$SP/agents/backup
cd $A/src-head
for s in api web backup-agent; do
  start=$(date +%s)
  if docker build --platform linux/amd64 -q -f deploy/Dockerfile.$s -t home-erp-local-qaamd:$s-0.4.0-alpha.0 . > $A/logs/build-amd64-$s.log 2>&1; then echo "BUILD $s ok $(( $(date +%s)-start ))s"; else echo "BUILD $s FAILED"; tail -20 $A/logs/build-amd64-$s.log; fi
done
echo BUILDS-DONE
