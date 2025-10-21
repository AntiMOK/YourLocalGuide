# Security Guidelines

This file documents recommended best practices for handling secrets and sensitive files in this repository.

## Keep secrets out of Git
- Do NOT commit `.env` files or files containing private keys, service account JSON, or credentials.
- Use `.env.example` to document required variables with placeholder values.

## .gitignore
- Ensure `.gitignore` includes all sensitive files and build artifacts.
- Confirm `.gitignore` contains: `.env`, `node_modules/`, `dist/`, `.firebase/`, and IDE folders.

## Local development
- Use `.env.local` for local secrets and add to `.gitignore`.
- Use Firebase Emulator Suite for local testing instead of using production services.

## CI/CD
- Store secrets in your CI provider (GitHub Actions Secrets, GitLab CI/CD variables, etc.).
- Do not echo secrets in CI logs.

## Credentials & Keys
- Rotate keys regularly and remove unused keys.
- Use least-privilege permissions for service accounts.

## Storing Service Account Files
- Do not store service account JSON files in the repo. Use environment variables or secret managers.

## Example `.env.example`
```
VITE_FIREBASE_API_KEY=your_firebase_api_key_here
VITE_FIREBASE_AUTH_DOMAIN=your_project_id.firebaseapp.com
VITE_FIREBASE_PROJECT_ID=your_project_id
```

## Reporting an incident
- Immediately rotate compromised keys.
- Revoke tokens where possible and notify relevant stakeholders.

## Purging secrets from Git history (scripts included)

Two helper scripts are provided in `scripts/` to purge sensitive files or replace secret strings from your git history. Use them only after rotating the exposed keys.

Linux/Mac (bash): `scripts/purge-git-history.sh`

PowerShell (Windows): `scripts/purge-git-history.ps1`

Example usage (Bash):
```bash
# Dry run: will not push changes
./scripts/purge-git-history.sh --repo git@github.com:your/repo.git --delete-files "functions/.runtimeconfig.json" --replace-strings "AIzaSyC4MxzEnQNFG6kNVzQ-JPc_aE4h5wQ9W-8==>REDACTED" 

# Apply & push cleaned history (force push)
./scripts/purge-git-history.sh --repo git@github.com:your/repo.git --delete-files "functions/.runtimeconfig.json" --replace-strings "AIzaSyC4MxzEnQNFG6kNVzQ-JPc_aE4h5wQ9W-8==>REDACTED" --push
```

Safety notes:
- Rotating keys is the first priority. Purging history is destructive and requires all collaborators to re-clone after.
- Test the script on a local mirror before pushing.
- If you prefer, I can prepare the exact command lines for your repository and run them locally with your confirmation.

## CI secret scanning (TruffleHog)

A GitHub Actions workflow `.github/workflows/trufflehog.yml` has been added to run TruffleHog on PRs and pushes to `main`. It uses the Truffle Security action and scans the checked-out repository for high-entropy strings and known secret patterns.

Notes:
- The action uses the repository's `GITHUB_TOKEN` and will post results as workflow logs. It does not automatically revoke secrets; treat findings as alerts to rotate keys and remove leaked values.
- You can tune the action by editing `.github/workflows/trufflehog.yml` and passing extra args to the action if you need different sensitivity or excluded paths.

## Helper scripts: set Firebase functions config from env

Two small helpers are available to set Firebase Functions runtime config from an environment variable and optionally deploy:

- `scripts/set-functions-config.sh` — Bash (Linux/macOS, WSL). Usage examples:

```bash
# export the secret and project
export GEMINI_KEY=sk_live_... 
export FIREBASE_PROJECT=your-firebase-project-id

# Set the functions config (dry):
./scripts/set-functions-config.sh --project $FIREBASE_PROJECT --env-var GEMINI_KEY

# Set and deploy functions:
./scripts/set-functions-config.sh --project $FIREBASE_PROJECT --env-var GEMINI_KEY --deploy
```

- `scripts/set-functions-config.ps1` — PowerShell (Windows). Example:

```powershell
$env:GEMINI_KEY = 'sk_live_...'
$env:FIREBASE_PROJECT = 'your-firebase-project-id'

# Set config
.\scripts\set-functions-config.ps1 -Project $env:FIREBASE_PROJECT -EnvVarName GEMINI_KEY

# Set and deploy
.\scripts\set-functions-config.ps1 -Project $env:FIREBASE_PROJECT -EnvVarName GEMINI_KEY -Deploy
```

These helpers call the `firebase` CLI; ensure `firebase-tools` is installed and you're authenticated (`firebase login`). The scripts intentionally refuse to run if the target env var is empty.
