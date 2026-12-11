# ScheduleBoardRevamp

This project uses Angular 16.2 and Bryntum Scheduler Pro 5.6.5.

## New schedule board POC

The existing board remains the default (`UseLegacyScheduleBoard=true`). Open
`http://localhost:4200/?UseLegacyScheduleBoard=false` to opt into the new board.
Append `&kiosk=true` for a read-only board. This URL flag is local POC configuration,
not the production application's environment feature-flag integration.

The new path uses a synchronous mock v2 service, not real HTTP endpoints.
Only synthetic reference data and assignments are stored in a separate browser-storage
namespace. Use **Reset sample data** to reset the selected demo branch. Legacy
behavior and endpoints are not changed; there are no dual writes or migration.
Invalid stored data produces a visible error; **Recover POC storage** offers an
explicit confirmation to clear all synthetic POC branches without touching other storage.
In development builds, **View POC storage** displays a read-only snapshot of the
mock's browser storage, including all demo branches and soft-deleted assignments.
Use **Refresh** to read it again. The inspector is not available in kiosk mode or
production builds.

- Drag a project onto a primary foreman row, or click a project, to create an
  assignment. Choose workers from any crew; no workers is also valid.
- Right-click or double-click an item to edit its project, primary crew, dates,
  workers, and notes. Blank worker boundaries inherit the assignment's corresponding
  start/end. Clear a boundary with **Use crew start/end** to restore inheritance.
- Moving an assignment shifts explicit worker overrides by the same amount.
  Resizing preserves overrides and rejects any effective worker interval outside
  the assignment. Changing primary crew preserves scheduled workers.
- Dragging a worker vertically replaces its employee within its original assignment;
  it does not transfer it to another assignment. Duplicate employees within an
  assignment are rejected. Overlaps across assignments are permitted.
- Crew assignments are dark blue and workers light blue, including projections on
  repeated employee rows. Projections share underlying identity and are not extra
  stored schedules.
- Right-click to copy; right-click a primary foreman row to paste an assignment.
  Worker paste explicitly selects a same-project destination assignment and employee.
  Copies keep effective dates and receive new IDs; individual-worker copies store
  explicit times. Cut/paste is not included.
- Deleting an assignment soft-deletes it and all its worker displays. Deleting a
  worker removes only that entry. Kiosk disables all mutation paths.
- Hide/show crew members is bulk collapse/expand; individual expansion remains
  available. It does not modify schedule data.

The mock validates complete operations before persisting and returns canonical
records. Dates are UTC ISO timestamps in storage and browser-local time in the UI;
range queries return whole assignments overlapping `[startDate, endDate)`. Branch
timezone policy, real v2 transport, shared-backend concurrency, production flags,
dual writes, migration, Dogwood deployment, and PTO remain integration work.

## Development server

Run `npm start` for a dev server. Navigate to `http://localhost:4200/`. The application will automatically reload if you change any of the source files.

The application is client-rendered and bootstraps the schedule board directly, without routing or a server-rendering entry point.

Use **Reset zoom** in the Scheduler header to restore the current week's seven-day view (Sunday through Saturday).

Use **Hide crew members** in the Scheduler header to collapse all crew groups and hide worker rows while keeping foreman rows visible. Select **Show crew members** to expand the groups again.

Projects contain jobs; each job references a crew and contains schedules. A crew contains one foreman and its workers, both represented as employees. Each schedule references an employee and has start and end dates. The foreman's row is labeled with their name followed by "'s Crew" (for example, "Bob's Crew"), with only workers nested underneath.

Projects can only be dropped onto foreman rows. The confirmation dialog shows dates first, followed by the required foreman selection and worker search. All workers in the dropped foreman's crew are initially selected. Search by worker or crew name to add workers from other crews; results show a bold worker name on the left and a muted crew name on the right. Added workers appear as compact toggle buttons below the search, alongside the foreman's workers. All worker buttons show the worker's name and crew. Selected buttons are green; deselected buttons are gray and can be selected again. Changing foremen resets all workers to only the new foreman's crew. Confirming creates one schedule for the foreman and each selected worker on their respective rows, all attached to the project's highest-ID job. Selecting no workers still schedules the foreman.

Schedule items support copy, cut, paste, and delete using their context menus or keyboard shortcuts. Paste onto an employee row using the empty schedule area's context menu. Copies stay in the original job, keep the project label and copied dates, and receive a new schedule ID; cut/paste reassigns the existing schedule. Deletion also removes the schedule from its job. Resource-row clipboard and delete menu actions remain disabled.

Double-click a schedule item or choose **Edit event** from its right-click menu to change its employee and start/end dates. Each edit affects only that schedule, keeps its project and job, and updates foreman coverage. The project name is read-only. Double-clicking or click-dragging across an empty row does not create an event; create schedules by dragging projects onto foremen instead.

Worker schedules are checked against the combined coverage of all foremen on the same project (across its jobs). Only uncovered portions are highlighted yellow with a warning symbol, and a warning panel lists the affected workers and times. Coverage updates automatically after scheduling, moving, resizing, pasting, reassigning, or deleting items. Extending foreman coverage clears the relevant warning and highlight without splitting the worker's underlying schedule.

## Keyboard shortcuts

Shortcuts apply when the Scheduler has focus; `Ctrl` means `Cmd` on macOS.

| Shortcut | Action |
| --- | --- |
| `Delete` / `Backspace` on a schedule item | Delete the selected schedule |
| `Ctrl`+`C` / `Ctrl`+`X` / `Ctrl`+`V` | Copy / cut / paste schedule items |
| Arrow keys | Navigate between cells |
| `Shift`+Arrow keys | Extend the selection |
| `Home` / `End` | Move to the first / last column in the current row |
| `Ctrl`+`Home` / `Ctrl`+`End` | Move to the first / last cell |
| `PageUp` / `PageDown` | Navigate one page up / down |
| `Space` on a crew row | Expand or collapse the crew |
| `ArrowRight` / `ArrowLeft` on a crew row | Expand / collapse the crew |

## Code scaffolding

Run `ng generate component component-name` to generate a new component. You can also use `ng generate directive|pipe|service|class|guard|interface|enum|module`.

## Build

Run `ng build` to build the project. The build artifacts will be stored in the `dist/` directory.

## Running unit tests

Run `ng test` to execute the unit tests via [Karma](https://karma-runner.github.io).

## Further help

To get more help on the Angular CLI use `ng help` or go check out the [Angular CLI Overview and Command Reference](https://angular.dev/tools/cli) page.
