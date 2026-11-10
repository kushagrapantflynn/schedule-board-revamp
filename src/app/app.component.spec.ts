import { TestBed } from '@angular/core/testing';
import {
  AppComponent,
  getProjectTimeRangeFromPreview,
  getLatestJobForProject,
  captureProjectTimes,
  restoreProjectTimes
} from './app.component';
import { Scheduler, SchedulerEventModel, SchedulerProjectModel, SchedulerResourceModel } from '@bryntum/schedulerpro';

describe('AppComponent', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [AppComponent],
    }).compileComponents();
  });

  it('should create the app', () => {
    const fixture = TestBed.createComponent(AppComponent);
    const app = fixture.componentInstance;
    expect(app).toBeTruthy();
  });

  it('should render all project cards', () => {
    const fixture = TestBed.createComponent(AppComponent);
    fixture.detectChanges();
    const compiled = fixture.nativeElement as HTMLElement;
    const cards = compiled.querySelectorAll<HTMLElement>('.project-card');

    expect(cards.length).toBe(fixture.componentInstance.projects.length);
    fixture.componentInstance.projects.forEach((project, index) => {
      expect(cards[index].dataset['projectId']).toBe(String(project.id));
      expect(cards[index].textContent).toContain(project.name);
    });
  });

  it('should select the highest-id job for a project', () => {
    const crew = {
      id: 'crew',
      foreman: { id: 1, name: 'Bob' },
      workers: []
    };
    const project = {
      id: 1,
      name: 'Project',
      jobs: [
        { id: 12, crew, schedules: [] },
        { id: 10, crew, schedules: [] }
      ]
    };

    expect(getLatestJobForProject(project)?.id).toBe(12);
  });

  it('should derive project dates from the drag preview edges', () => {
    const startDate = new Date(2026, 10, 4, 9);
    const endDate = new Date(2026, 10, 5, 15);
    const getDateFromXY = jasmine.createSpy()
      .and.returnValues(startDate, endDate);

    const timeRange = getProjectTimeRangeFromPreview(getDateFromXY, {
      left: 120,
      right: 360,
      top: 48
    });

    expect(timeRange).toEqual({ startDate, endDate });
    expect(getDateFromXY.calls.allArgs()).toEqual([
      [[120, 48], 'floor', false, true],
      [[360, 48], 'ceil', false, true]
    ]);
  });

  it('should initialize the scheduler', () => {
    const fixture = TestBed.createComponent(AppComponent);
    fixture.detectChanges();
    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('.scheduler-header h1')?.textContent).toBe('Scheduler');
    expect(compiled.querySelector('.scheduler-host .b-scheduler')).not.toBeNull();
  });

  it('should render schedulable foreman crew rows with only workers underneath', () => {
    const fixture = TestBed.createComponent(AppComponent);
    fixture.detectChanges();
    const app = fixture.componentInstance;
    const compiled = fixture.nativeElement as HTMLElement;
    const host = compiled.querySelector<HTMLElement>('.b-scheduler');
    if (!host) {
      throw new Error('Scheduler element not found');
    }
    const scheduler = Scheduler.fromElement(host);
    if (!(scheduler instanceof Scheduler)) {
      throw new Error('Scheduler instance not found');
    }

    for (const [index, name] of ["Bob's Crew", "John's Crew"].entries()) {
      const crew = app.projects[0].jobs[index].crew;
      const resource = scheduler.resourceStore.getById(crew.foreman.id);
      expect(resource.get('name')).toBe(name);
      expect(scheduler.resourceStore.getById(crew.id)).toBeFalsy();
      expect(app.employees).toContain(crew.foreman);
      for (const employee of crew.workers) {
        expect(app.employees).toContain(employee);
        expect(resource.contains(employee.id)).toBeTrue();
        expect(scheduler.resourceStore.getById(employee.id).get('name')).toBe(employee.name);
      }
    }
    for (const [id, name, workerIds] of [
      [6, "Maria's Crew", [7, 8]],
      [9, "David's Crew", [10, 11, 12]],
      [13, "Sarah's Crew", [14, 15]]
    ] as const) {
      const resource = scheduler.resourceStore.getById(id);
      expect(resource.get('name')).toBe(name);
      for (const workerId of workerIds) {
        expect(resource.contains(workerId)).toBeTrue();
      }
    }
    expect(app.employees.length).toBe(15);
    expect(new Set(app.employees.map(employee => employee.id)).size).toBe(15);
    expect(scheduler.resourceStore.count).toBe(15);
  });

  it('should give a foreman without workers the same font weight as other foremen', () => {
    const fixture = TestBed.createComponent(AppComponent);
    fixture.detectChanges();
    const compiled = fixture.nativeElement as HTMLElement;
    const parent = compiled.querySelector<HTMLElement>('[data-id="1"] .b-tree-cell');
    const leaf = compiled.querySelector<HTMLElement>('[data-id="3"] .b-tree-cell');
    if (!parent || !leaf) {
      throw new Error('Foreman cells not found');
    }

    expect(getComputedStyle(leaf).fontWeight).toBe('600');
    expect(getComputedStyle(leaf).fontWeight).toBe(getComputedStyle(parent).fontWeight);
    expect(leaf.querySelector('.b-tree-icon')).not.toBeNull();
  });

  for (const employeeIndex of [0, 1]) {
    it(`should schedule a ${employeeIndex === 0 ? 'foreman' : 'worker'} on the latest job and display the project`, () => {
      const fixture = TestBed.createComponent(AppComponent);
      fixture.detectChanges();
      const app = fixture.componentInstance;
      const project = app.projects[0];
      const employee = app.employees[employeeIndex];
      const startDate = new Date(2026, 10, 4, 9);
      const endDate = new Date(2026, 10, 4, 11);

      app.openScheduleConfirmation(project, employee, { startDate, endDate });
      fixture.detectChanges();

      const compiled = fixture.nativeElement as HTMLElement;
      expect(compiled.querySelector('.schedule-dialog')).not.toBeNull();
      expect(compiled.querySelector('.schedule-dialog-employee')?.textContent).toContain(employee.name);
      expect(app.pendingSchedule?.startDate).toBe('2026-11-04T09:00');
      expect(app.pendingSchedule?.endDate).toBe('2026-11-04T11:00');

      app.confirmSchedule();
      fixture.detectChanges();

      const latestJob = getLatestJobForProject(project);
      expect(latestJob?.schedules.length).toBe(1);
      expect(latestJob?.schedules[0]).toEqual({
        id: 1,
        employee,
        startDate,
        endDate
      });
      expect(latestJob?.schedules[0].employee).toBe(employee);
      expect(project.jobs[0].schedules).toEqual([]);

      const schedulerHost = compiled.querySelector<HTMLElement>('.b-scheduler');
      if (!schedulerHost) {
        throw new Error('Scheduler element not found');
      }
      const scheduler = Scheduler.fromElement(schedulerHost);
      if (!(scheduler instanceof Scheduler)) {
        throw new Error('Scheduler instance not found');
      }
      const event = scheduler.eventStore.getById(1);
      expect(event.get('name')).toBe(project.name);
      expect(event.get('resourceId')).toBe(employee.id);
      expect(compiled.querySelector('.schedule-dialog')).toBeNull();
    });
  }

  it('should retain the original project dates when pasted to another person', () => {
    const originalStart = new Date(2026, 10, 4, 9, 15);
    const originalEnd = new Date(2026, 10, 4, 11, 45);
    const original = { id: 101, startDate: originalStart, endDate: originalEnd };
    const copiedTimes = captureProjectTimes([original]);
    const pasted = {
      id: 101,
      startDate: new Date(2026, 10, 5, 14),
      endDate: new Date(2026, 10, 5, 16, 30)
    };

    restoreProjectTimes([original], [pasted], copiedTimes);

    expect(pasted.startDate).toEqual(originalStart);
    expect(pasted.endDate).toEqual(originalEnd);
    expect(original.startDate).toEqual(originalStart);
    expect(original.endDate).toEqual(originalEnd);
  });

  it('should copy, cut, paste, and delete schedule items without changing rows', async () => {
    const fixture = TestBed.createComponent(AppComponent);
    fixture.detectChanges();
    const app = fixture.componentInstance;
    const project = app.projects[0];
    const startDate = new Date(2026, 10, 4, 9, 15);
    const endDate = new Date(2026, 10, 4, 11, 45);
    app.openScheduleConfirmation(project, app.employees[0], { startDate, endDate });
    app.confirmSchedule();

    const host = (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>('.b-scheduler');
    if (!host) {
      throw new Error('Scheduler element not found');
    }
    const scheduler = Scheduler.fromElement(host);
    if (!(scheduler instanceof Scheduler)) {
      throw new Error('Scheduler instance not found');
    }
    const engine = scheduler.project;
    if (!(engine instanceof SchedulerProjectModel)) {
      throw new Error('Scheduler project not found');
    }
    await engine.commitAsync();
    const original = scheduler.eventStore.getById(1);
    const alice = scheduler.resourceStore.getById(2);
    const john = scheduler.resourceStore.getById(3);
    if (!(original instanceof SchedulerEventModel) ||
        !(alice instanceof SchedulerResourceModel) ||
        !(john instanceof SchedulerResourceModel)) {
      throw new Error('Schedule or employee records not found');
    }

    const job = getLatestJobForProject(project)!;
    const rowCount = scheduler.resourceStore.count;
    expect(scheduler.features.eventCopyPaste).toBeTruthy();
    expect(scheduler.features.eventMenu).toBeTruthy();
    expect(scheduler.features.scheduleMenu).toBeTruthy();
    for (const feature of ['cellCopyPaste', 'cellMenu', 'rowCopyPaste', 'resourceMenu'] as const) {
      expect(scheduler.features[feature]).withContext(feature).toBeFalse();
    }

    await scheduler.features.eventCopyPaste.copyEvents([original]);
    await scheduler.features.eventCopyPaste.pasteEvents(new Date(2026, 10, 8), alice);
    await engine.commitAsync();

    expect(job.schedules.length).toBe(2);
    const copied = job.schedules.find(schedule => schedule.id !== 1)!;
    expect(copied.employee).toBe(app.employees[1]);
    expect(copied.startDate).toEqual(startDate);
    expect(copied.endDate).toEqual(endDate);
    expect(original.resourceId).toBe(1);
    expect(scheduler.eventStore.getById(copied.id).get('name')).toBe(project.name);
    expect(scheduler.eventStore.getById(copied.id).get('resourceId')).toBe(2);

    await scheduler.features.eventCopyPaste.pasteEvents(new Date(2026, 10, 9), john);
    await engine.commitAsync();
    expect(new Set(job.schedules.map(schedule => schedule.id)).size).toBe(3);
    expect(job.schedules.length).toBe(3);

    await scheduler.features.eventCopyPaste.copyEvents([original], true);
    expect(job.schedules[0].employee).toBe(app.employees[0]);
    await scheduler.features.eventCopyPaste.pasteEvents(new Date(2026, 10, 10), john);
    await engine.commitAsync();

    expect(job.schedules.length).toBe(3);
    expect(job.schedules.find(schedule => schedule.id === 1)?.employee).toBe(app.employees[2]);
    expect(original.startDate).toEqual(startDate);
    expect(original.endDate).toEqual(endDate);
    expect(original.resourceId).toBe(3);
    expect(project.jobs[0].schedules).toEqual([]);
    expect(app.projects[1].jobs.every(item => item.schedules.length === 0)).toBeTrue();

    scheduler.eventStore.remove(original);
    await engine.commitAsync();
    expect(job.schedules.length).toBe(2);
    expect(job.schedules.some(schedule => schedule.id === 1)).toBeFalse();
    expect(scheduler.eventStore.getById(1)).toBeFalsy();
    expect(scheduler.resourceStore.count).toBe(rowCount);

    app.openScheduleConfirmation(project, app.employees[0], { startDate, endDate });
    app.confirmSchedule();
    await engine.commitAsync();
    expect(new Set(job.schedules.map(schedule => schedule.id)).size).toBe(3);
    expect(scheduler.eventStore.count).toBe(3);
  });

  for (const direction of ['in', 'out'] as const) {
    it(`should reset to this week after zooming ${direction}`, () => {
      const fixture = TestBed.createComponent(AppComponent);
      fixture.detectChanges();
      const compiled = fixture.nativeElement as HTMLElement;
      const host = compiled.querySelector<HTMLElement>('.b-scheduler');
      if (!host) {
        throw new Error('Scheduler element not found');
      }
      const scheduler = Scheduler.fromElement(host);
      if (!(scheduler instanceof Scheduler)) {
        throw new Error('Scheduler instance not found');
      }
      const startDate = new Date();
      startDate.setHours(0, 0, 0, 0);
      startDate.setDate(startDate.getDate() - startDate.getDay());
      const endDate = new Date(startDate);
      endDate.setDate(endDate.getDate() + 7);

      expect(scheduler.startDate).toEqual(startDate);
      expect(scheduler.endDate).toEqual(endDate);
      const preset = scheduler.viewPreset;
      if (direction === 'in') {
        scheduler.zoomIn(2);
      } else {
        scheduler.zoomOut(2);
      }
      expect(scheduler.viewPreset).not.toBe(preset);
      scheduler.setTimeSpan(new Date(2020, 0, 1), new Date(2020, 0, 8));

      compiled.querySelector<HTMLButtonElement>('.reset-zoom')!.click();

      expect(scheduler.startDate).toEqual(startDate);
      expect(scheduler.endDate).toEqual(endDate);
      expect(scheduler.viewPreset).toBe(preset);
      expect(scheduler.timeResolution).toEqual({ unit: 'minute', increment: 15 });
    });
  }
});
