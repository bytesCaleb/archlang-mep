# Changelog

## 0.2.2 (2026-12-14)

- The New Zealand rules name the wiring standard's edition: AS/NZS 3000:2018 with
  Amendments 1 to 3, which the Electricity (Safety) Regulations 2010 require from
  13 November 2026.
- RCD protection: the lighting and power circuits are marked RCD (30 mA) on the circuit
  schedule, in the take-off's circuits and in the workbook's cable table, with a check on the
  summary.

## 0.2.1 (2026-12-14)

- A comment after the plan's closing brace no longer drops the services from the sheets,
  and a plan whose opening brace is on its own line gets its A3 paper, scale and theme.
- The take-off names the job from the plan's title as ArchLang reads it, not from the first
  `project "..."` in the file, which could be a comment.
- `takeoff.json` and the workbook's summary list the job's settings.
- An `&` in the project's name prints correctly in the workbook's page footer.
- When a drawing or file cannot be written, the command line says which one, without a
  stack trace.
- The Chinese rule set says 电热水器 and 烟感探测器 again: ArchLang 1.72.1 draws every
  Chinese character in PNG.
- Tests for falls between the table columns, drains flatter than the table, and an 80 mm
  drain beside a WC.

## 0.2.0 (2026-12-08)

- Supply pipes run along the walls in the ceiling space and drop to each outlet (or under
  the floor and rise, `waterPipes.route`), each sized for the outlets it serves. The cold main
  comes in through the outside wall nearest the toby with a main isolating valve
  (G12/AS1 5.5.1), and the tempering valve now has its cold feed.
- The setting-out schedule measures each outlet on the wall its fixture backs onto.

Water supply and drainage are worked out from NZBC G12/AS1 and G13/AS1-AS2 (New Zealand rules).

- Hot water: fixtures for washing and bathing take tempered water through a tempering valve
  beside the cylinder; the kitchen and laundry take it straight from the cylinder. Hot pipes
  take the G12/AS1 Table 4 size for each fixture, and runs longer than the table assumes are
  flagged.
- Drainage: each fixture's discharge units size its pipe and the drain at the set falls.
  The drawing marks sizes, falls and invert depths; long wastes and WCs that need one get a
  vent, the main drain an 80 mm vent; access points go where drains join, at turns and just
  inside the boundary; the gully nearest the boundary is the overflow relief gully.
- The take-off lists pipe by size, the tempering valve and its non-return valves, vents, the
  cylinder's valves, relief drain, safe tray and seismic restraint. The checks cover the
  council connection depth, the trench beside the foundation, the relief drain length, buried
  pipe cover and the pressure test.
- Settings for a job (`--settings job.json`, or `settings` in `planServices`): the cylinder's
  supply, 45 °C buildings, wetback or solar cylinders, larger hot pipes, cold pipe sizes,
  falls, cover, drain and WC pipe sizes, the drain's distance from the walls, and the depths
  of the council connection and the foundation.
- A plan can place the hot water cylinder, the toby, the council connection and gully traps
  itself with `mep hwc`, `mep toby`, `mep sewer`, `mep gully` and `mep org`; the rest is worked out
  around them.
- New symbols `tv`, `vent` and `org`, and the `tempered` run.
- Needs ArchLang 1.72.1 or later, which draws every Chinese character in PNG.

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
