import { TestBed } from '@angular/core/testing';
import {
  AppComponent,
  getProjectTimeRangeFromPreview,
  getLatestJobForProject
} from './app.component';
import { Scheduler } from '@bryntum/schedulerpro';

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

  it('should retain crew labels and render foremen and workers as employee rows', () => {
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

    for (const [index, name] of ['North Crew', 'South Crew'].entries()) {
      const crew = app.projects[0].jobs[index].crew;
      const resource = scheduler.resourceStore.getById(crew.id);
      expect(resource.get('name')).toBe(name);
      for (const employee of [crew.foreman, ...crew.workers]) {
        expect(app.employees).toContain(employee);
        expect(resource.contains(employee.id)).toBeTrue();
        expect(scheduler.resourceStore.getById(employee.id).get('name')).toBe(employee.name);
      }
    }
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

  it('should disable scheduler menus, editing, and clipboard actions', () => {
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

    for (const feature of [
      'cellCopyPaste',
      'cellMenu',
      'eventCopyPaste',
      'eventEdit',
      'eventMenu',
      'headerMenu',
      'resourceMenu',
      'rowCopyPaste',
      'scheduleMenu',
      'simpleEventEdit'
    ] as const) {
      expect(scheduler.features[feature]).withContext(feature).toBeFalsy();
    }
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
