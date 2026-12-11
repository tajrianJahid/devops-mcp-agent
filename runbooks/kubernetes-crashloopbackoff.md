# Kubernetes pod in CrashLoopBackOff

A pod in CrashLoopBackOff starts, crashes, and is restarted by Kubernetes with an increasing back-off delay.

## Find the failing pod

Run `kubectl get pods -n <namespace>` and look for pods with status CrashLoopBackOff and a rising RESTARTS count.

## Read the logs from the crashed container

Run `kubectl logs <pod> -n <namespace> --previous` to see the logs from the container run that crashed, not the current one.

## Check events and exit codes

Run `kubectl describe pod <pod> -n <namespace>`. Look at Last State, the exit code and the Events section.
- Exit code 137 or reason OOMKilled: the container ran out of memory. Raise the memory limit or fix the leak.
- Exit code 1: the application failed on start. Check missing environment variables, secrets or config maps.
- Liveness probe failures: the probe may be too strict or the app too slow to start. Add or tune a startupProbe.

## Roll back if a deployment caused it

If the crash started after a release, run `kubectl rollout undo deployment/<name> -n <namespace>` and confirm with `kubectl rollout status`.
