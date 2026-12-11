import { NgComponentOutlet } from '@angular/common';
import { Component } from '@angular/core';
import { AppComponent } from './app.component';
import { ScheduleBoardComponent } from './schedule-board.component';

export function useLegacyScheduleBoard(search: string): boolean {
  return new URLSearchParams(search).get('UseLegacyScheduleBoard') !== 'false';
}

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [NgComponentOutlet],
  template: '<ng-container *ngComponentOutlet="board"></ng-container>'
})
export class ScheduleBoardShellComponent {
  readonly legacy = useLegacyScheduleBoard(window.location.search);
  readonly board = this.legacy ? AppComponent : ScheduleBoardComponent;
}
