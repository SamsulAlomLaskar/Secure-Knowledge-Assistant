# Dead Code Detector

Analyze code repo
## Scope

Current selection if highlighted.
Otherwise the active file.
If @path is provided, analyze that file or directory recursively.

## Detect

### Unused Code
Unused functions
Unused classes
Unused methods
Unused variables and constants
Unused imports and exports
Unused React hooks or utilities

### Orphaned Code
Files with no incoming references
Components never rendered
Utilities never imported
Routes with no reachable entry point

### Unreachable Code
Code after return, throw, break, or continue
Impossible branches
Redundant conditions

### Duplicate Candidates
Near-identical helper functions
Repeated logic suitable for consolidation

## Safety Rules

**Never delete code automatically.**
Mark each finding as:
  - **High confidence**
  - **Medium confidence**
  - **Needs verification**
Ignore intentionally exported public APIs unless there is strong evidence they are unused.
Ignore dynamic imports, reflection, plugin registration, and framework entry points unless verified.

## Output Format

For each finding provide:

| Item | Confidence | Why |
|------|------------|-----|
| src/utils/date.ts:formatDate | High | No references found. |
| src/components/OldBanner.tsx | Medium | No imports outside test fixtures. |

Then provide:

### Safe Cleanup Plan

Remove unused imports.
Remove unreachable statements.
Verify orphaned files before deletion.
Consolidate duplicate helpers where behavior is identical.

Do **not** modify files unless explicitly asked.