import { TestBed } from '@angular/core/testing';
import {
  AppComponent,
  captureProjectTimes,
  getProjectTimeRangeFromPreview,
  getProjectAssignmentResourceIds,
  filterPeopleToAdd,
  restoreProjectTimes
} from './app.component';
import { Model, Scheduler } from '@bryntum/schedulerpro';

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

  it('should assign a crew project to every person under that crew', () => {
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

  it('should filter people already in a crew and match search text', () => {
    const people = [
      { id: 1, name: 'Bob' },
      { id: 2, name: 'Alice' },
      { id: 3, name: 'John' }
    ];

    expect(filterPeopleToAdd(people, ' jo ', personId => personId === 1)).toEqual([
      { id: 3, name: 'John' }
    ]);
  });

  it('should add a person to another crew without removing them from their current crew', () => {
    const fixture = TestBed.createComponent(AppComponent);
    fixture.detectChanges();
    const compiled = fixture.nativeElement as HTMLElement;
    const addButton = compiled.querySelector<HTMLButtonElement>('.crew-add-button');
    if (!addButton) {
      throw new Error('Crew add button not found');
    }

    addButton.click();
    fixture.detectChanges();

    const johnOption = Array.from(compiled.querySelectorAll<HTMLButtonElement>('.crew-person-option'))
      .find(option => option.textContent?.trim() === 'John');
    if (!johnOption) {
      throw new Error('John was not available to add');
    }
    johnOption.click();
    fixture.detectChanges();

    const schedulerHost = compiled.querySelector<HTMLElement>('.b-scheduler');
    if (!schedulerHost) {
      throw new Error('Scheduler element not found');
    }
    const scheduler = Scheduler.fromElement(schedulerHost);
    if (!(scheduler instanceof Scheduler)) {
      throw new Error('Scheduler instance not found');
    }

    const northCrew = scheduler.resourceStore.getById('north-crew');
    const southCrew = scheduler.resourceStore.getById('south-crew');
    expect(Array.isArray(northCrew.children)).toBeTrue();
    expect((northCrew.children as Model[]).some(child => child.get('name') === 'John')).toBeTrue();
    expect(southCrew.contains(3)).toBeTrue();
    expect(compiled.querySelector('.crew-picker')).toBeNull();
  });

  it('should initialize the scheduler', () => {
    const fixture = TestBed.createComponent(AppComponent);
    fixture.detectChanges();
    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('.scheduler-header h1')?.textContent).toBe('Scheduler');
    expect(compiled.querySelector('.scheduler-host .b-scheduler')).not.toBeNull();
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
