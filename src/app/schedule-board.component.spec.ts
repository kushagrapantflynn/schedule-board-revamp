import { TestBed } from '@angular/core/testing';
import { BOARD_STORAGE, STORAGE_INSPECTOR, ScheduleBoardComponent } from './schedule-board.component';
import { ScheduleBoardShellComponent, useLegacyScheduleBoard } from './schedule-board-shell.component';
import { AppComponent } from './app.component';
import { crews, employees, projects, STORAGE_KEY } from './schedule-board-api';

class TestStorage implements Storage {
  private readonly values = new Map<string, string>();
  get length(): number { return this.values.size; }
  clear(): void { this.values.clear(); }
  getItem(key: string): string | null { return this.values.get(key) ?? null; }
  key(index: number): string | null { return [...this.values.keys()][index] ?? null; }
  removeItem(key: string): void { this.values.delete(key); }
  setItem(key: string, value: string): void { this.values.set(key, value); }
}

describe('Schedule board POC', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [ScheduleBoardComponent, ScheduleBoardShellComponent],
      providers: [
        { provide: BOARD_STORAGE, useFactory: () => new TestStorage() },
        { provide: STORAGE_INSPECTOR, useValue: true }
      ]
    }).compileComponents();
  });

  it('keeps the existing board as the default and requires an explicit false flag', () => {
    expect(useLegacyScheduleBoard('')).toBeTrue();
    expect(useLegacyScheduleBoard('?UseLegacyScheduleBoard=true')).toBeTrue();
    expect(useLegacyScheduleBoard('?UseLegacyScheduleBoard=unknown')).toBeTrue();
    expect(useLegacyScheduleBoard('?UseLegacyScheduleBoard=false')).toBeFalse();
    const initializeNew = spyOn(ScheduleBoardComponent.prototype, 'ngAfterViewInit').and.callThrough();
    const initializeLegacy = spyOn(AppComponent.prototype, 'ngAfterViewInit').and.callThrough();
    const fixture = TestBed.createComponent(ScheduleBoardShellComponent);
    fixture.detectChanges();
    expect(initializeLegacy).toHaveBeenCalled();
    expect(initializeNew).not.toHaveBeenCalled();
  });

  it('creates through the editor, keeps null overrides and persists explicit overrides atomically', () => {
    const fixture = TestBed.createComponent(ScheduleBoardComponent);
    fixture.detectChanges();
    const app = fixture.componentInstance;
    app.createDraft(projects[0].id, crews[0].id);
    const draft = app.draft!;
    if (!draft.workers.length) {
      throw new Error('Sample crew must have a worker.');
    }
    draft.workers[0].startTime = draft.startTime;
    draft.workers[0].note = 'Worker note';
    app.save();
    expect(app.error).toBe('');
    expect(app.draft).toBeNull();
    const created = app.assignments.find(item => item.schedules.some(worker => worker.note === 'Worker note'))!;
    expect(created.schedules[0].startTime).not.toBeNull();
    expect(created.schedules[0].endTime).toBeNull();
    const workerId = created.schedules[0].id;
    app.edit({ assignmentId: created.id, workerId });
    app.draft!.workers[0].startTime = '2000-01-01T00:00';
    spyOn(console, 'error');
    app.save();
    expect(app.error).not.toBe('');
    expect(app.draft).not.toBeNull();
    expect(app.assignments.find(item => item.id === created.id)!.schedules[0].startTime)
      .toBe(created.schedules[0].startTime);
  });

  it('projects one crew identity in dark blue and worker identity in light blue on repeated employee rows', () => {
    const fixture = TestBed.createComponent(ScheduleBoardComponent);
    fixture.detectChanges();
    const app = fixture.componentInstance;
    const crew = crews.find(value => crews.some(other => other.id !== value.id && other.workerIds.includes(value.foremanId)))!;
    expect(crew).toBeDefined();
    app.createDraft(projects[0].id, crew.id);
    app.save();
    const assignment = app.assignments[app.assignments.length - 1];
    const primaryEvents = app.scheduler!.eventStore.records.filter(event => String(event.id).startsWith(`${assignment.id}:crew:`));
    expect(primaryEvents.length).toBeGreaterThan(1);
    expect(primaryEvents.every(event => event.get('eventColor') === '#174a7e')).toBeTrue();

    const otherCrew = crews.find(value => value.id !== crew.id && value.workerIds.includes(crew.foremanId))!;
    app.createDraft(projects[0].id, otherCrew.id);
    app.save();
    const workerAssignment = app.assignments[app.assignments.length - 1];
    const worker = workerAssignment.schedules.find(value => value.employeeId === crew.foremanId)!;
    const workerEvents = app.scheduler!.eventStore.records.filter(event =>
      String(event.id).startsWith(`${workerAssignment.id}:worker:${worker.id}:`));
    expect(workerEvents.length).toBeGreaterThan(1);
    expect(workerEvents.every(event => event.get('eventColor') === '#67b7ef')).toBeTrue();
    app.deleteItem({ assignmentId: assignment.id });
    expect(app.scheduler!.eventStore.records.some(event => String(event.id).startsWith(`${assignment.id}:`))).toBeFalse();
    expect(app.assignments.some(value => value.id === workerAssignment.id)).toBeTrue();
  });

  it('bulk hides and shows worker rows without deleting schedules', async () => {
    const fixture = TestBed.createComponent(ScheduleBoardComponent);
    fixture.detectChanges();
    const app = fixture.componentInstance;
    app.createDraft(projects[0].id, crews[0].id);
    app.save();
    const count = app.scheduler!.eventStore.count;
    const childId = `crew:${crews[0].id}:employee:${crews[0].workerIds[0]}`;
    await app.toggleMembers();
    expect(app.scheduler!.resourceStore.records.some(row => row.id === childId)).toBeFalse();
    expect(app.scheduler!.eventStore.count).toBe(count);
    await app.toggleMembers();
    expect(app.scheduler!.resourceStore.records.some(row => row.id === childId)).toBeTrue();
  });

  it('replaces an employee on vertical drag while keeping ownership and untouched inherited boundaries', () => {
    const fixture = TestBed.createComponent(ScheduleBoardComponent);
    fixture.detectChanges();
    const app = fixture.componentInstance;
    app.createDraft(projects[0].id, crews[0].id);
    app.save();
    const original = app.assignments[app.assignments.length - 1];
    const worker = original.schedules[0];
    const replacement = employees.find(employee => !original.schedules.some(value => value.employeeId === employee.id))!;
    const record = app.scheduler!.eventStore.records.find(value =>
      String(value.id).startsWith(`${original.id}:worker:${worker.id}:`))!;
    const target = app.scheduler!.resourceStore.records.find(row => row.get('employeeId') === replacement.id)!;
    const finalize = jasmine.createSpy('finalize');
    app.scheduler!.trigger('beforeEventDropFinalize', {
      context: {
        async: false, valid: true, finalize, eventRecords: [record], newResource: target,
        dropData: { events: [{
          eventRecord: record, startDate: new Date(original.startTime), endDate: new Date(original.endTime)
        }] }
      }
    });
    expect(finalize).toHaveBeenCalledWith(false);
    expect(app.error).toBe('');
    const updated = app.assignments.find(value => value.id === original.id)!;
    expect(updated.crewId).toBe(original.crewId);
    expect(updated.schedules.find(value => value.id === worker.id)).toEqual({
      ...worker, employeeId: replacement.id
    });
  });

  it('rejects invalid worker resizes before changing persisted or rendered schedules', () => {
    const fixture = TestBed.createComponent(ScheduleBoardComponent);
    fixture.detectChanges();
    const app = fixture.componentInstance;
    app.createDraft(projects[0].id, crews[0].id);
    app.save();
    const original = app.assignments[app.assignments.length - 1];
    const worker = original.schedules[0];
    const record = app.scheduler!.eventStore.records.find(value =>
      String(value.id).startsWith(`${original.id}:worker:${worker.id}:`))!;
    const finalize = jasmine.createSpy('finalize');
    spyOn(console, 'error');
    app.scheduler!.trigger('beforeEventResizeFinalize', {
      context: {
        async: false, finalize, eventRecord: record,
        startDate: new Date(+new Date(original.startTime) - 3600000), endDate: new Date(original.endTime)
      }
    });
    expect(finalize).toHaveBeenCalledWith(false);
    expect(app.error).not.toBe('');
    expect(app.api!.get(app.branchCode, original.id)).toEqual(original);
    expect(app.assignments.find(value => value.id === original.id)).toEqual(original);
  });

  it('surfaces corrupt storage and clears only POC data after explicit recovery confirmation', () => {
    const first = TestBed.createComponent(ScheduleBoardComponent);
    first.detectChanges();
    first.componentInstance.createDraft();
    first.componentInstance.save();
    const storage = TestBed.inject(BOARD_STORAGE);
    const pocKey = storage.key(0)!;
    first.destroy();
    storage.setItem(pocKey, '{invalid');
    storage.setItem('unrelated', 'preserve');
    spyOn(console, 'error');
    const fixture = TestBed.createComponent(ScheduleBoardComponent);
    fixture.detectChanges();
    const app = fixture.componentInstance;
    expect(app.error).not.toBe('');
    app.clearPocStorage();
    expect(storage.getItem(pocKey)).toBe('{invalid');
    app.recoveryRequested = true;
    app.clearPocStorage();
    expect(app.error).toBe('');
    expect(app.assignments).toEqual([]);
    expect(storage.getItem('unrelated')).toBe('preserve');
  });

  it('displays and refreshes only the complete POC storage, including deleted entries', () => {
    const fixture = TestBed.createComponent(ScheduleBoardComponent);
    fixture.detectChanges();
    const app = fixture.componentInstance;
    const element = fixture.nativeElement as HTMLElement;
    const storage = TestBed.inject(BOARD_STORAGE);
    storage.setItem('unrelated', 'must not be shown');
    app.createDraft();
    app.save();
    const assignment = app.assignments[app.assignments.length - 1];
    app.deleteItem({ assignmentId: assignment.id });
    const button = Array.from(element.querySelectorAll('button'))
      .find(value => value.textContent?.trim() === 'View POC storage')!;
    button.click();
    fixture.detectChanges();
    const contents = element.querySelector<HTMLElement>('[aria-label="POC storage contents"]')!;
    expect(contents.textContent).toContain(assignment.id);
    expect(contents.textContent).toContain('"isDeleted": true');
    expect(contents.textContent).not.toContain('must not be shown');
    const previous = contents.textContent;
    storage.setItem(STORAGE_KEY, '{"version":2,"branches":{"other":[]}}');
    element.querySelector<HTMLButtonElement>('.storage-inspector footer button')!.click();
    fixture.detectChanges();
    expect(contents.textContent).not.toBe(previous);
    expect(contents.textContent).toContain('"other": []');
    element.querySelector<HTMLButtonElement>('.storage-inspector footer button:last-child')!.click();
    fixture.detectChanges();
    expect(element.querySelector('.storage-inspector')).toBeNull();
  });

  it('shows malformed mock data as raw text and reports storage read failures', () => {
    const fixture = TestBed.createComponent(ScheduleBoardComponent);
    fixture.detectChanges();
    const app = fixture.componentInstance;
    const storage = TestBed.inject(BOARD_STORAGE);
    storage.setItem(STORAGE_KEY, '{invalid');
    app.openStorageInspector();
    fixture.detectChanges();
    const element = fixture.nativeElement as HTMLElement;
    expect(element.querySelector('pre')?.textContent).toBe('{invalid');
    expect(element.querySelector('.storage-inspector [role="alert"]')?.textContent).toContain('not valid JSON');
    spyOn(storage, 'getItem').and.throwError('Storage unavailable');
    spyOn(console, 'error');
    app.refreshStorageInspector();
    fixture.detectChanges();
    expect(element.querySelector('pre')?.textContent).toBe('');
    expect(element.querySelector('.storage-inspector [role="alert"]')?.textContent).toContain('Storage unavailable');
  });

  it('blocks every public mutation path in kiosk mode', () => {
    const fixture = TestBed.createComponent(ScheduleBoardComponent);
    const app = fixture.componentInstance;
    Object.defineProperty(app, 'kiosk', { value: true });
    fixture.detectChanges();
    const api = app.api!;
    const create = spyOn(api, 'create').and.callThrough();
    const update = spyOn(api, 'update').and.callThrough();
    const remove = spyOn(api, 'delete').and.callThrough();
    const reset = spyOn(api, 'reset').and.callThrough();
    app.createDraft();
    expect(app.draft).toBeNull();
    app.deleteItem({ assignmentId: 'anything' });
    app.resetSamples();
    app.copy({ assignmentId: 'anything' });
    app.edit({ assignmentId: 'anything' });
    app.paste();
    expect(create).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
    expect(remove).not.toHaveBeenCalled();
    expect(reset).not.toHaveBeenCalled();
    expect(app.clipboard).toBeNull();
    expect(app.scheduler!.readOnly).toBeTrue();
    expect((fixture.nativeElement as HTMLElement).querySelector('.context-menu')).toBeNull();
    app.openStorageInspector();
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).querySelector('.storage-inspector')).toBeNull();
    expect((fixture.nativeElement as HTMLElement).textContent).not.toContain('View POC storage');
  });
});
