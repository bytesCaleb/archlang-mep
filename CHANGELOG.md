# Changelog

## Unreleased

- `convert/`: read a floor-plan drawing (a vector PDF, a scan or a phone photo) into an
  ArchLang plan, with the scripts that check it against the example house. Python, kept in the
  repository and not part of the npm package.

## 0.1.0 (2026-12-07)

First version.

- Services sheets E-01 (electrical) and P-01 (plumbing and drainage) for any ArchLang plan,
  with rule sets for New Zealand, Australia, the United States and China.
- Setting-out sheets E-02 and P-02 (A3, 1:50) with every point numbered, and the matching
  schedules (New Zealand rules).
- Material take-off for the electrician, the plumber and the builder, as JSON and as an Excel
  workbook with unit prices to fill in (New Zealand rules).
- The `mep`, `mepline`, `mepnote` and `mepid` elements for ArchLang, usable inside placed
  components.
- The `archlang-mep` command.
