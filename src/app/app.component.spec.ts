import { TestBed } from '@angular/core/testing';
import {
  AppComponent,
  getProjectTimeRangeFromPreview,
  getLatestJobForProject,
  captureProjectTimes,
  getUncoveredTimeRanges,
  restoreProjectTimes
} from './app.component';
import { Scheduler, SchedulerEventModel, SchedulerProjectModel, SchedulerResourceModel } from '@bryntum/schedulerpro';

describe('AppComponent', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [AppComponent],
    }).compileComponents();
  });

  it('should calculate exact gaps using combined, overlapping, adjacent foreman coverage', () => {
    const time = (hour: number) => new Date(2026, 10, 11, hour);
    const worker = { startDate: time(8), endDate: time(17) };
    const range = (start: number, end: number) => ({ startDate: time(start), endDate: time(end) });
    expect(getUncoveredTimeRanges(worker, [])).toEqual([worker]);
    expect(getUncoveredTimeRanges(worker, [range(7, 10), range(9, 12), range(12, 14), range(16, 18)]))
      .toEqual([range(14, 16)]);
    expect(getUncoveredTimeRanges(worker, [range(10, 15)])).toEqual([range(8, 10), range(15, 17)]);
    expect(getUncoveredTimeRanges(worker, [range(8, 17)])).toEqual([]);
    expect(getUncoveredTimeRanges(worker, [range(5, 8), range(17, 20)])).toEqual([worker]);
    expect(getUncoveredTimeRanges(worker, [range(7, 18)])).toEqual([]);
  });

  it('should dynamically highlight only uncovered portions and combine foremen across jobs of the same project', async () => {
    const fixture = TestBed.createComponent(AppComponent);
    fixture.detectChanges();
    const app = fixture.componentInstance;
    const host = (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>('.b-scheduler')!;
    const scheduler = Scheduler.fromElement(host);
    if (!(scheduler instanceof Scheduler) || !(scheduler.project instanceof SchedulerProjectModel)) {
      throw new Error('Scheduler not initialized');
    }
    const engine = scheduler.project;
    const time = (hour: number) => {
      const date = new Date(scheduler.startDate);
      date.setDate(date.getDate() + 2);
      date.setHours(hour);
      return date;
    };
    const settle = async () => {
      await engine.commitAsync();
      await Promise.resolve();
      fixture.detectChanges();
    };
    const project = app.projects[0];
    app.openScheduleConfirmation(project, app.crews[0].foreman, { startDate: time(8), endDate: time(17) });
    app.confirmSchedule();
    await settle();
    const foreman = scheduler.eventStore.getById(1);
    if (!(foreman instanceof SchedulerEventModel)) {
      throw new Error('Foreman event missing');
    }
    expect(app.coverageWarnings).toEqual([]);
    foreman.set({ endDate: time(15) });
    await settle();
    expect(app.coverageWarnings.map(warning => [warning.startDate, warning.endDate]))
      .toEqual([[time(15), time(17)]]);
    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('[role="alert"]')?.textContent).toContain('Alice');
    const gap = compiled.querySelector<HTMLElement>('.schedule-coverage-gap')!;
    expect(gap).not.toBeNull();
    expect(parseFloat(gap.style.left)).toBeCloseTo(100 * 7 / 9, 1);
    expect(parseFloat(gap.style.width)).toBeCloseTo(100 * 2 / 9, 1);
    expect(gap.textContent).toContain('\u26a0');
    expect(scheduler.eventStore.count).toBe(2);
    expect(project.jobs[1].schedules[0].endDate).toEqual(time(15));

    foreman.set({ endDate: time(17) });
    await settle();
    expect(app.coverageWarnings).toEqual([]);
    expect(compiled.querySelector('.schedule-coverage-gap')).toBeNull();
    expect(compiled.querySelector('[role="alert"]')).toBeNull();

    foreman.set({ startDate: time(10), endDate: time(15) });
    await settle();
    expect(app.coverageWarnings.length).toBe(2);
    app.openScheduleConfirmation(project, app.crews[1].foreman, { startDate: time(15), endDate: time(17) });
    app.confirmSchedule();
    const otherForemanSchedule = project.jobs[1].schedules.pop()!;
    project.jobs[0].schedules.push(otherForemanSchedule);
    await settle();
    expect(app.coverageWarnings.map(warning => [warning.startDate, warning.endDate]))
      .toEqual([[time(8), time(10)]]);

    app.openScheduleConfirmation(app.projects[1], app.crews[0].foreman, { startDate: time(8), endDate: time(10) });
    app.pendingSchedule!.selectedWorkerIds.clear();
    app.confirmSchedule();
    await settle();
    expect(app.coverageWarnings.length).toBe(1);
    scheduler.eventStore.remove(foreman);
    await settle();
    expect(app.coverageWarnings.map(warning => [warning.startDate, warning.endDate]))
      .toEqual([[time(8), time(15)]]);
    scheduler.eventStore.remove(scheduler.eventStore.getById(2));
    await settle();
    expect(app.coverageWarnings).toEqual([]);
    expect(compiled.querySelector('.schedule-coverage-gap')).toBeNull();
  });

  it('should create the app', () => {
    const fixture = TestBed.createComponent(AppComponent);
    const app = fixture.componentInstance;
    expect(app).toBeTruthy();
  });

  it('should disable empty-row creation and edit existing schedules from double-click and the event menu', async () => {
    const fixture = TestBed.createComponent(AppComponent);
    fixture.detectChanges();
    const app = fixture.componentInstance;
    const host = (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>('.b-scheduler')!;
    const scheduler = Scheduler.fromElement(host);
    if (!(scheduler instanceof Scheduler) || !(scheduler.project instanceof SchedulerProjectModel)) {
      throw new Error('Scheduler not initialized');
    }
    const engine = scheduler.project;
    const time = (hour: number) => {
      const date = new Date(scheduler.startDate);
      date.setDate(date.getDate() + 2);
      date.setHours(hour, 0, 0, 0);
      return date;
    };
    const settle = async () => {
      await engine.commitAsync();
      await Promise.resolve();
      fixture.detectChanges();
    };
    host.querySelector('.b-sch-timeaxis-cell')!.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    await settle();
    expect(scheduler.eventStore.count).toBe(0);

    const project = app.projects[0];
    app.openScheduleConfirmation(project, app.crews[0].foreman, { startDate: time(8), endDate: time(17) });
    app.confirmSchedule();
    await settle();
    const foreman = scheduler.eventStore.getById(1);
    const resource = scheduler.resourceStore.getById(app.crews[0].foreman.id);
    if (!(foreman instanceof SchedulerEventModel) || !(resource instanceof SchedulerResourceModel)) {
      throw new Error('Foreman event missing');
    }
    const edit = scheduler.features.eventEdit;
    const editSpy = spyOn(edit, 'editEvent').and.callThrough();
    await fixture.whenStable();
    scheduler.getElementFromEventRecord(foreman, resource)!
      .dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    expect(editSpy).toHaveBeenCalled();
    await editSpy.calls.mostRecent().returnValue;
    expect(edit.isEditing).toBeTrue();
    expect(edit.nameField.readOnly).toBeTrue();
    expect(edit.nameField.value).toBe(project.name);
    edit.endTimeField.value = time(15);
    const saved = new Promise<void>(resolve => scheduler.on({ afterEventEdit: () => resolve(), once: true }));
    edit.saveButton.element.click();
    await saved;
    await settle();
    const job = getLatestJobForProject(project)!;
    expect(job.schedules[0].endDate).toEqual(time(15));
    expect(job.schedules[1].endDate).toEqual(time(17));
    expect(app.coverageWarnings.map(warning => [warning.startDate, warning.endDate]))
      .toEqual([[time(15), time(17)]]);
    expect(foreman.name).toBe(project.name);
    expect(scheduler.eventStore.count).toBe(2);

    scheduler.getElementFromEventRecord(foreman, resource)!
      .dispatchEvent(new MouseEvent('contextmenu', { bubbles: true }));
    const editMenuItem = document.querySelector<HTMLElement>('.b-menuitem[data-ref="editEvent"]');
    expect(editMenuItem).not.toBeNull();
    editMenuItem!.click();
    expect(editSpy.calls.count()).toBe(2);
    await editSpy.calls.mostRecent().returnValue;
    edit.endTimeField.value = time(17);
    const resaved = new Promise<void>(resolve => scheduler.on({ afterEventEdit: () => resolve(), once: true }));
    edit.saveButton.element.click();
    await resaved;
    await settle();
    expect(job.schedules[0].endDate).toEqual(time(17));
    expect(app.coverageWarnings).toEqual([]);

    await edit.editEvent(foreman);
    edit.resourceField.value = app.crews[1].foreman.id;
    const reassigned = new Promise<void>(resolve => scheduler.on({ afterEventEdit: () => resolve(), once: true }));
    edit.saveButton.element.click();
    await reassigned;
    await settle();
    expect(job.schedules[0].employee).toBe(app.crews[1].foreman);
    expect(job.schedules.length).toBe(2);

    await edit.editEvent(foreman);
    edit.endTimeField.value = time(12);
    edit.cancelButton.element.click();
    await settle();
    expect(job.schedules[0].endDate).toEqual(time(17));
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

  it('should hide and show all crew members while keeping foreman rows visible', async () => {
    const fixture = TestBed.createComponent(AppComponent);
    fixture.detectChanges();
    const app = fixture.componentInstance;
    const compiled = fixture.nativeElement as HTMLElement;
    const toggle = compiled.querySelector<HTMLButtonElement>('.crew-toggle')!;

    expect(toggle.textContent?.trim()).toBe('Hide crew members');
    await app.toggleCrewMembers();
    fixture.detectChanges();

    expect(app.crewMembersHidden).toBeTrue();
    expect(toggle.textContent?.trim()).toBe('Show crew members');
    expect(compiled.querySelector('[data-id="1"]')).not.toBeNull();
    expect(compiled.querySelector('[data-id="2"]')).toBeNull();

    await app.toggleCrewMembers();
    fixture.detectChanges();

    expect(app.crewMembersHidden).toBeFalse();
    expect(compiled.querySelector('[data-id="2"]')).not.toBeNull();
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
      [13, "Sarah's Crew", [14]]
    ] as const) {
      const resource = scheduler.resourceStore.getById(id);
      expect(resource.get('name')).toBe(name);
      for (const workerId of workerIds) {
        expect(resource.contains(workerId)).toBeTrue();
      }
    }
    expect(new Set(app.employees.map(employee => employee.id)).size).toBe(app.employees.length);
    expect(scheduler.resourceStore.count).toBe(app.employees.length);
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

    it('should schedule a foreman and selected workers on the latest job and display the project', () => {
      const fixture = TestBed.createComponent(AppComponent);
      fixture.detectChanges();
      const app = fixture.componentInstance;
      const project = app.projects[0];
      const employee = app.crews[0].foreman;
      const startDate = new Date(2026, 10, 4, 9);
      const endDate = new Date(2026, 10, 4, 11);

      app.openScheduleConfirmation(project, employee, { startDate, endDate });
      fixture.detectChanges();

      const compiled = fixture.nativeElement as HTMLElement;
      expect(compiled.querySelector('.schedule-dialog')).not.toBeNull();
      expect(compiled.querySelector<HTMLSelectElement>('.schedule-dialog-foreman')?.value).toBe(String(employee.id));
      expect(app.pendingSchedule?.selectedWorkerIds).toEqual(new Set([2]));
      expect(app.pendingSchedule?.startDate).toBe('2026-11-04T09:00');
      expect(app.pendingSchedule?.endDate).toBe('2026-11-04T11:00');

      app.confirmSchedule();
      fixture.detectChanges();

      const latestJob = getLatestJobForProject(project);
      expect(latestJob?.schedules.length).toBe(2);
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
      expect(scheduler.eventStore.getById(2).get('resourceId')).toBe(2);
      expect(latestJob?.schedules[1].employee).toBe(app.crews[0].workers[0]);
      expect(compiled.querySelector('.schedule-dialog')).toBeNull();
    });

  it('should reject project confirmation on a worker', () => {
    const fixture = TestBed.createComponent(AppComponent);
    fixture.detectChanges();
    const app = fixture.componentInstance;
    app.openScheduleConfirmation(app.projects[0], app.crews[0].workers[0], {
      startDate: new Date(2026, 10, 4, 9),
      endDate: new Date(2026, 10, 4, 11)
    });
    expect(app.pendingSchedule).toBeNull();
    expect(app.projects.every(project => project.jobs.every(job => !job.schedules.length))).toBeTrue();
  });

  it('should reset workers when changing foreman and schedule only selected workers', () => {
    const fixture = TestBed.createComponent(AppComponent);
    fixture.detectChanges();
    const app = fixture.componentInstance;
    app.openScheduleConfirmation(app.projects[0], app.crews[0].foreman, {
      startDate: new Date(2026, 10, 4, 9),
      endDate: new Date(2026, 10, 4, 11)
    });
    fixture.detectChanges();
    const compiled = fixture.nativeElement as HTMLElement;
    compiled.querySelector<HTMLInputElement>('.other-worker-search')!.dispatchEvent(new Event('focus'));
    fixture.detectChanges();
    const extra = compiled.querySelector<HTMLButtonElement>('.other-worker-option[data-worker-id="10"]')!;
    extra.click();
    const select = compiled.querySelector<HTMLSelectElement>('.schedule-dialog-foreman')!;
    expect(select.options.length).toBe(app.crews.length);
    expect(Array.from(select.options).every(option => option.value !== '')).toBeTrue();
    select.value = '6';
    select.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(app.pendingSchedule?.foreman.id).toBe(6);
    expect(app.pendingSchedule?.selectedWorkerIds).toEqual(new Set([7, 8]));
    expect(app.pendingSchedule?.addedWorkerIds.size).toBe(0);
    expect(compiled.querySelector('.selected-other-worker')).toBeNull();
    compiled.querySelector<HTMLButtonElement>('[data-worker-id="8"]')!.click();
    app.confirmSchedule();
    const schedules = getLatestJobForProject(app.projects[0])!.schedules;
    expect(schedules.map(schedule => schedule.employee.id)).toEqual([6, 7]);
    expect(new Set(schedules.map(schedule => schedule.id)).size).toBe(2);
    expect(schedules.every(schedule => schedule.startDate.getHours() === 9 &&
      schedule.endDate.getHours() === 11)).toBeTrue();
  });

  it('should schedule the foreman with no workers selected, including an empty crew', () => {
    const fixture = TestBed.createComponent(AppComponent);
    fixture.detectChanges();
    const app = fixture.componentInstance;
    const timeRange = { startDate: new Date(2026, 10, 4, 9), endDate: new Date(2026, 10, 4, 11) };
    app.openScheduleConfirmation(app.projects[0], app.crews[0].foreman, timeRange);
    fixture.detectChanges();
    (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('[data-worker-id="2"]')!.click();
    expect(app.pendingSchedule?.selectedWorkerIds.size).toBe(0);
    expect(app.isPendingScheduleValid).toBeTrue();
    app.confirmSchedule();
    app.openScheduleConfirmation(app.projects[0], app.crews[1].foreman, timeRange);
    expect(app.pendingSchedule?.selectedWorkerIds.size).toBe(0);
    app.confirmSchedule();
    expect(getLatestJobForProject(app.projects[0])!.schedules.map(schedule => schedule.employee.id))
      .toEqual([1, 3]);
  });

  it('should search other crews and keep selected workers visible when the dropdown closes', () => {
    const fixture = TestBed.createComponent(AppComponent);
    fixture.detectChanges();
    const app = fixture.componentInstance;
    app.openScheduleConfirmation(app.projects[0], app.crews[0].foreman, {
      startDate: new Date(2026, 10, 4, 9),
      endDate: new Date(2026, 10, 4, 11)
    });
    fixture.detectChanges();
    const compiled = fixture.nativeElement as HTMLElement;
    const search = compiled.querySelector<HTMLInputElement>('.other-worker-search')!;
    expect(compiled.querySelector('.other-worker-dropdown')).toBeNull();
    expect(compiled.querySelector('.other-worker-toggle')).toBeNull();
    expect(compiled.querySelector('fieldset')).toBeNull();
    const controls = Array.from(compiled.querySelectorAll('input, select'));
    expect(controls.indexOf(compiled.querySelector('.schedule-dialog-foreman')!))
      .toBeGreaterThan(controls.indexOf(compiled.querySelectorAll('input[type="datetime-local"]')[1]));
    const crewWorker = compiled.querySelector<HTMLButtonElement>('.schedule-worker-option')!;
    expect(crewWorker.getAttribute('aria-pressed')).toBe('true');
    expect(crewWorker.classList.contains('worker-selected')).toBeTrue();
    expect(crewWorker.querySelector('strong')?.textContent).toBe('Alice');
    expect(crewWorker.querySelector('.worker-crew-name')?.textContent).toBe("Bob's Crew");
    expect(getComputedStyle(crewWorker).backgroundColor).toBe('rgb(217, 239, 223)');
    crewWorker.click();
    fixture.detectChanges();
    expect(getComputedStyle(crewWorker).backgroundColor).toBe('rgb(230, 233, 237)');
    crewWorker.click();
    fixture.detectChanges();
    search.dispatchEvent(new Event('focus'));
    fixture.detectChanges();
    search.value = ' eth ';
    search.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    const options = compiled.querySelectorAll<HTMLElement>('.other-worker-option');
    expect(options.length).toBe(1);
    expect(options[0].querySelector('strong')?.textContent).toBe('Ethan');
    expect(options[0].querySelector('.worker-crew-name')?.textContent).toBe("David's Crew");
    options[0].click();
    fixture.detectChanges();
    expect(compiled.querySelector('.selected-other-worker')?.getAttribute('aria-pressed')).toBe('true');
    search.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    fixture.detectChanges();
    expect(compiled.querySelector('.other-worker-dropdown')).toBeNull();
    expect(compiled.querySelector('.selected-other-worker strong')?.textContent).toBe('Ethan');
    expect(getComputedStyle(compiled.querySelector('.selected-other-worker')!).backgroundColor)
      .toBe('rgb(217, 239, 223)');
    const added = compiled.querySelector<HTMLButtonElement>('.selected-other-worker')!;
    expect(added.querySelector('.worker-crew-name')?.textContent).toBe("David's Crew");
    expect(getComputedStyle(added).width).not.toBe(getComputedStyle(added.parentElement!).width);
    expect(getComputedStyle(added).backgroundColor).toBe(getComputedStyle(crewWorker).backgroundColor);
    expect(app.pendingSchedule?.selectedWorkerIds).toEqual(new Set([2, 10]));
    compiled.querySelector<HTMLButtonElement>('.selected-other-worker')!.click();
    fixture.detectChanges();
    expect(app.pendingSchedule?.selectedWorkerIds).toEqual(new Set([2]));
    const addedWorker = compiled.querySelector<HTMLButtonElement>('.selected-other-worker')!;
    expect(addedWorker.getAttribute('aria-pressed')).toBe('false');
    expect(addedWorker.classList.contains('worker-selected')).toBeFalse();
    expect(getComputedStyle(addedWorker).backgroundColor).toBe('rgb(230, 233, 237)');
    addedWorker.click();
    fixture.detectChanges();
    expect(app.pendingSchedule?.selectedWorkerIds).toEqual(new Set([2, 10]));
    expect(compiled.querySelector('.selected-other-worker')?.getAttribute('aria-pressed')).toBe('true');
    search.dispatchEvent(new Event('focus'));
    fixture.detectChanges();
    const currentSearch = compiled.querySelector<HTMLInputElement>('.other-worker-search')!;
    currentSearch.value = "maria's";
    currentSearch.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(compiled.querySelectorAll('.other-worker-option').length).toBe(2);
    currentSearch.value = 'nonexistent worker';
    currentSearch.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(compiled.querySelector('.other-worker-results')?.textContent).toContain('No matching workers.');
    currentSearch.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    fixture.detectChanges();
    expect(compiled.querySelector('.other-worker-dropdown')).toBeNull();
  });

  it('should not create any schedules for invalid dates or a cancelled confirmation', () => {
    const fixture = TestBed.createComponent(AppComponent);
    fixture.detectChanges();
    const app = fixture.componentInstance;
    app.openScheduleConfirmation(app.projects[0], app.crews[2].foreman, {
      startDate: new Date(2026, 10, 4, 9),
      endDate: new Date(2026, 10, 4, 11)
    });
    app.pendingSchedule!.endDate = app.pendingSchedule!.startDate;
    fixture.detectChanges();
    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector<HTMLButtonElement>('.schedule-dialog-confirm')!.disabled).toBeTrue();
    app.confirmSchedule();
    expect(getLatestJobForProject(app.projects[0])!.schedules).toEqual([]);
    app.pendingSchedule!.endDate = '2026-11-04T11:00';
    app.cancelSchedule();
    expect(app.pendingSchedule).toBeNull();
    expect(getLatestJobForProject(app.projects[0])!.schedules).toEqual([]);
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

  it('should copy, cut, paste, and delete schedule items without changing rows', async () => {
    const fixture = TestBed.createComponent(AppComponent);
    fixture.detectChanges();
    const app = fixture.componentInstance;
    const project = app.projects[0];
    const startDate = new Date(2026, 10, 4, 9, 15);
    const endDate = new Date(2026, 10, 4, 11, 45);
    app.openScheduleConfirmation(project, app.employees[0], { startDate, endDate });
    app.pendingSchedule!.selectedWorkerIds.clear();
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
    for (const feature of ['cellCopyPaste', 'cellMenu', 'rowCopyPaste', 'resourceMenu', 'eventDragCreate'] as const) {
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
    app.pendingSchedule!.selectedWorkerIds.clear();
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
