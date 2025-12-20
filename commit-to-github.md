# Commit Changes to CheckCells Repository

## Prerequisites
- Git must be installed: https://git-scm.com/download/win
- Or use GitHub Desktop: https://desktop.github.com/

## Steps to Commit

### 1. Initialize Git Repository (if not already initialized)
```bash
git init
```

### 2. Add Remote Repository
```bash
git remote add origin https://github.com/vanderleijunior9/CheckCells.git
```

If remote already exists, you can update it:
```bash
git remote set-url origin https://github.com/vanderleijunior9/CheckCells.git
```

### 3. Check Current Status
```bash
git status
```

### 4. Stage All Changes
```bash
git add .
```

Or stage specific files:
```bash
git add src/components/CameraView.tsx
git add src/services/driverClient.ts
# Add other files as needed
```

### 5. Commit Changes
```bash
git commit -m "Update camera view and driver client functionality"
```

Replace the commit message with a descriptive message about your changes.

### 6. Check Remote Branch
```bash
git branch -M main
```

### 7. Pull Latest Changes (if repository exists on GitHub)
```bash
git pull origin main --allow-unrelated-histories
```

### 8. Push to GitHub
```bash
git push -u origin main
```

## Authentication
If you get authentication errors:
- Use a Personal Access Token (Settings > Developer settings > Personal access tokens)
- Or use SSH keys
- Or use GitHub Desktop for easier authentication


