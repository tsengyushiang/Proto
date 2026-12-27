#!/bin/sh
# Deploys to Docker Desktop Kubernetes. Install, test and build all run inside the pod.
set -e
cd "$(dirname "$0")"
k="kubectl --context docker-desktop"

$k apply -f k8s.yaml
# kubectl on Windows cannot read binary data from a pipe, so go through a file.
tar czf .source.tgz package.json package-lock.json tsconfig.json vite.config.ts index.html shared server src tests
trap 'rm -f .source.tgz' EXIT
# Not "apply": it keeps a copy of what it applied in an annotation, which the source has outgrown.
source="create configmap source --from-file=source.tgz=.source.tgz"
$k -n proto $source --dry-run=client -o yaml | $k -n proto replace -f - ||
  $k -n proto $source
$k -n proto rollout restart deploy/proto
$k -n proto rollout status deploy/proto --timeout=300s
