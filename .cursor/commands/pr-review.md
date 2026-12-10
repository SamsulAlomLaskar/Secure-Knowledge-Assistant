---
description: Review the requested file, changes, or pull request for bugs, code quality, performance, security, and merge readiness.
---

# PR Review

Review the requested scope:
- Selection → review selection.
- Active file → review file.
- `@path` → review file/directory.
- PR or all changes → review the full change set.

## Check

- Correctness (bugs, edge cases, null handling)
- Code quality (readability, duplication, complexity)
- Performance (renders, memory, network)
- Security (validation, auth, secrets)
- Reliability (async, cleanup, timeouts)
- Testing (missing coverage)
- TypeScript and breaking changes

## Rules

- Prioritize actionable production issues.
- Ignore formatting-only changes.
- Avoid unnecessary refactoring.
- Respect existing project patterns.

## Output

- **Summary:** Critical, High, Medium, Low
- **Findings:** Severity, file/location, issue, fix
- **Good changes:** Notable improvements
- **Merge assessment:** Ready, Merge after fixes, or Do not merge