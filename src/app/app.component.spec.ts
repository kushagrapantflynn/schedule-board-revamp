import { TestBed } from '@angular/core/testing';
import {
  AppComponent,
  getProjectTimeRangeFromPreview,
  getProjectAssignmentResourceIds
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

  it('should resolve all leaf resources for a crew project', () => {
    const resources = [
      {
        id: 'north-crew',
        name: 'North Crew',
        children: [
          { id: 1, name: 'Bob' },
          {
            id: 'team',
            name: 'Team',
            children: [{ id: 2, name: 'Alice' }]
          }
        ]
      },
      {
        id: 'south-crew',
        name: 'South Crew',
        children: [{ id: 3, name: 'John' }]
      }
    ];

    expect(getProjectAssignmentResourceIds('north-crew', resources)).toEqual([1, 2]);
    expect(getProjectAssignmentResourceIds(1, resources)).toEqual([1]);
  });

  it('should initialize the scheduler', () => {
    const fixture = TestBed.createComponent(AppComponent);
    fixture.detectChanges();
    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('.scheduler-header h1')?.textContent).toBe('Scheduler');
    expect(compiled.querySelector('.scheduler-host .b-scheduler')).not.toBeNull();
  });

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

    expect(scheduler.enableDeleteKey).toBeFalse();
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
      'simpleEventEdit',
      'timeAxisHeaderMenu'
    ] as const) {
      expect(scheduler.features[feature]).withContext(feature).toBeFalse();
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
