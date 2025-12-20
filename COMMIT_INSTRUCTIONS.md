# Instructions to Commit Changes to CheckCells Repository

## Step 1: Initialize Git Repository (if not already done)
```bash
cd C:\Users\kosel\Downloads\CheckCells-main
git init
```

## Step 2: Add the Remote Repository
```bash
git remote add origin https://github.com/vanderleijunior9/CheckCells.git
```

## Step 3: Check Current Status
```bash
git status
```

## Step 4: Stage Your Changes
```bash
# Stage all changes
git add .

# OR stage specific files
git add src/components/CameraView.tsx
git add src/services/driverClient.ts
# ... add other files as needed
```

## Step 5: Commit Your Changes
```bash
git commit -m "Your commit message describing the changes"
```

## Step 6: Pull Latest Changes (if any)
```bash
git pull origin main --rebase
```

## Step 7: Push Your Changes
```bash
git push -u origin main
```

## Alternative: If you need to create a new branch
```bash
git checkout -b your-branch-name
git add .
git commit -m "Your commit message"
git push -u origin your-branch-name
```

## Common Issues:
- If you get authentication errors, you may need to:
  1. Use a Personal Access Token instead of password
  2. Or configure SSH keys
  3. Or use GitHub Desktop for easier authentication


