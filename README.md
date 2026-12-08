# ScheduleBoardRevamp

This project uses Angular 16.2 and Bryntum Scheduler Pro 5.6.5.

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
