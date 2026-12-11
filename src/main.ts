import { bootstrapApplication } from '@angular/platform-browser';
import { appConfig } from './app/app.config';
import { ScheduleBoardShellComponent } from './app/schedule-board-shell.component';

bootstrapApplication(ScheduleBoardShellComponent, appConfig)
  .catch((err) => console.error(err));
