import { CommonModule } from '@angular/common';
import { AfterViewInit, Component, ElementRef, InjectionToken, OnDestroy, OnInit, ViewChild, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Scheduler, SchedulerEventModel, SchedulerResourceModel } from '@bryntum/schedulerpro';
import {
  ScheduleBoardApi, ProjectAssignment, WorkerSchedule, STORAGE_KEY, crews, employees, projects, effectiveTimes
} from './schedule-board-api';
import { STORAGE_INSPECTOR_ENABLED } from './storage-inspector.config';

interface BoardRow {
  id: string;
  name: string;
  employeeId: number;
  crewId: string;
  primary: boolean;
  expanded?: boolean;
  children?: BoardRow[];
}

export interface BoardItem {
  assignmentId: string;
  workerId?: string;
}

interface WorkerDraft {
  id: string;
  employeeId: number;
  startTime: string;
  endTime: string;
  note: string;
}

interface AssignmentDraft {
  id?: string;
  projectId: number;
  crewId: string;
  startTime: string;
  endTime: string;
  note: string;
  workers: WorkerDraft[];
}

interface DropContext {
  async: boolean;
  valid: boolean;
  finalize: (accept: boolean) => void;
  eventRecords: SchedulerEventModel[];
  newResource: SchedulerResourceModel;
  dropData: { events: { eventRecord: SchedulerEventModel; startDate: Date; endDate: Date }[] };
}

export const BOARD_STORAGE = new InjectionToken<Storage>('Schedule board POC storage', {
  providedIn: 'root', factory: () => window.localStorage
});

export const STORAGE_INSPECTOR = new InjectionToken<boolean>('Development storage inspector', {
  providedIn: 'root', factory: () => STORAGE_INSPECTOR_ENABLED
});

function localInput(value: string): string {
  const date = new Date(value);
  const offset = date.getTimezoneOffset() * 60000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 16);
}

function utc(value: string): string {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) {
    throw new Error('Enter a valid date and time.');
  }
  return date.toISOString();
}

@Component({
  selector: 'app-schedule-board',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './schedule-board.component.html',
  styleUrls: ['./schedule-board.component.scss']
})
export class ScheduleBoardComponent implements OnInit, AfterViewInit, OnDestroy {
  @ViewChild('host', { static: true }) private host!: ElementRef<HTMLDivElement>;
  readonly crews = crews;
  readonly employees = employees;
  readonly projects = projects;
  readonly branchCode = '22';
  readonly kiosk = new URLSearchParams(window.location.search).get('kiosk') === 'true';
  readonly storageKey = STORAGE_KEY;
  api?: ScheduleBoardApi;
  scheduler?: Scheduler;
  assignments: ProjectAssignment[] = [];
  error = '';
  hidden = false;
  busy = false;
  workerSearch = '';
  draft: AssignmentDraft | null = null;
  menu: { x: number; y: number; item?: BoardItem; row?: BoardRow } | null = null;
  clipboard: (BoardItem & { projectId: number }) | null = null;
  pasteDraft: { assignmentId: string; employeeId: number } | null = null;
  recoveryRequested = false;
  storageInspectorOpen = false;
  storageSnapshot = '';
  storageSnapshotError = '';
  private readonly rows = new Map<string, BoardRow>();
  private readonly items = new Map<string, BoardItem>();
  private readonly storage = inject(BOARD_STORAGE);
  private readonly inspectorEnabled = inject(STORAGE_INSPECTOR);
  private draggedProjectId?: number;
  private destroyed = false;
  private readonly start = new Date();
  private readonly end = new Date();

  get storageInspectorEnabled(): boolean {
    return this.inspectorEnabled && !this.kiosk;
  }

  ngOnInit(): void {
    this.start.setHours(0, 0, 0, 0);
    this.start.setDate(this.start.getDate() - this.start.getDay());
    this.end.setTime(this.start.getTime());
    this.end.setDate(this.end.getDate() + 7);
    this.run(() => {
      this.api = new ScheduleBoardApi(this.storage);
      this.reload();
    });
  }

  ngAfterViewInit(): void {
    this.scheduler = new Scheduler({
      appendTo: this.host.nativeElement,
      startDate: this.start,
      endDate: this.end,
      viewPreset: { base: 'weekAndDay', timeResolution: { unit: 'minute', increment: 15 } },
      snap: true,
      rowHeight: 52,
      readOnly: this.kiosk,
      enableDeleteKey: false,
      createEventOnDblClick: false,
      multiEventSelect: false,
      columns: [{ type: 'tree', field: 'name', text: 'Crew / employee', width: 220 }],
      features: {
        tree: true,
        eventEdit: false,
        simpleEventEdit: false,
        eventMenu: false,
        scheduleMenu: false,
        eventCopyPaste: false,
        eventDragCreate: false,
        cellMenu: false,
        cellCopyPaste: false,
        headerMenu: false,
        resourceMenu: false,
        rowCopyPaste: false
      },
      listeners: {
        beforeEventDrag: () => !this.kiosk && !this.busy,
        beforeEventResize: () => !this.kiosk && !this.busy,
        beforeEventDropFinalize: ({ context }: { context: DropContext }) => this.finalizeDrop(context),
        beforeEventResizeFinalize: ({ context }: {
          context: {
            eventRecord: SchedulerEventModel; startDate: Date; endDate: Date;
            async: boolean; finalize: (accept: boolean) => void;
          };
        }) => {
          context.async = true;
          const item = this.itemFor(context.eventRecord);
          context.finalize(false);
          this.mutate(() => this.changeTimes(item, context.startDate, context.endDate));
        },
        eventDblClick: ({ eventRecord }: { eventRecord: SchedulerEventModel }) => {
          this.edit(this.itemFor(eventRecord));
        },
        eventContextMenu: ({ eventRecord, event }: { eventRecord: SchedulerEventModel; event: MouseEvent }) => {
          event.preventDefault();
          this.openMenu(event, this.itemFor(eventRecord));
        },
        scheduleContextMenu: ({ resourceRecord, event }: {
          resourceRecord: SchedulerResourceModel; event: MouseEvent;
        }) => {
          event.preventDefault();
          this.openMenu(event, undefined, this.rows.get(String(resourceRecord.id)));
        }
      }
    });
    this.render();
  }

  private run(operation: () => void): boolean {
    try {
      operation();
      this.error = '';
      return true;
    } catch (error: unknown) {
      this.error = error instanceof Error ? error.message : 'Schedule operation failed.';
      console.error('Schedule board POC:', error);
      return false;
    }
  }

  private mutate(operation: () => void): boolean {
    if (this.kiosk) {
      this.error = 'Kiosk is read-only.';
      return false;
    }
    if (!this.api) {
      this.error = 'The mock schedule service is unavailable. Reset the sample data or reload.';
      return false;
    }
    return this.run(() => {
      operation();
      this.reload();
    });
  }

  private service(): ScheduleBoardApi {
    if (!this.api) {
      throw new Error('The mock schedule service is unavailable.');
    }
    return this.api;
  }

  openStorageInspector(): void {
    if (!this.storageInspectorEnabled) {
      return;
    }
    this.storageInspectorOpen = true;
    this.refreshStorageInspector();
  }

  refreshStorageInspector(): void {
    if (!this.storageInspectorEnabled || !this.storageInspectorOpen) {
      return;
    }
    this.storageSnapshotError = '';
    try {
      const raw = this.service().readRawStorage();
      if (raw === null) {
        this.storageSnapshot = 'No POC data has been saved yet.';
        return;
      }
      try {
        this.storageSnapshot = JSON.stringify(JSON.parse(raw), null, 2);
      } catch {
        this.storageSnapshot = raw;
        this.storageSnapshotError = 'Stored data is not valid JSON; showing the raw value.';
      }
    } catch (error: unknown) {
      this.storageSnapshot = '';
      this.storageSnapshotError = error instanceof Error ? error.message : 'Unable to read POC storage.';
      console.error('Schedule board POC storage inspector:', error);
    }
  }

  reload(): void {
    this.assignments = this.service().list(this.branchCode, this.start.toISOString(), this.end.toISOString());
    this.render();
  }

  render(): void {
    const scheduler = this.scheduler;
    if (!scheduler || this.destroyed) {
      return;
    }
    this.rows.clear();
    const resources = crews.map(crew => {
      const ids = new Set(crew.workerIds);
      this.assignments.filter(item => item.crewId === crew.id)
        .forEach(item => item.schedules.forEach(worker => ids.add(worker.employeeId)));
      const children = [...ids].map(employeeId => ({
        id: `crew:${crew.id}:employee:${employeeId}`,
        name: this.employeeName(employeeId), employeeId, crewId: crew.id, primary: false
      }));
      const row: BoardRow = {
        id: `crew:${crew.id}`, name: crew.name, employeeId: crew.foremanId,
        crewId: crew.id, primary: true, expanded: !this.hidden,
        children: children.length ? children : undefined
      };
      this.rows.set(row.id, row);
      children.forEach(child => this.rows.set(child.id, child));
      return row;
    });
    const events: {
      id: string; resourceId: string; name: string; startDate: string; endDate: string; eventColor: string;
    }[] = [];
    this.items.clear();
    for (const assignment of this.assignments) {
      const crew = crews.find(value => value.id === assignment.crewId);
      if (!crew) {
        throw new Error(`Unknown crew ${assignment.crewId}.`);
      }
      const name = this.projects.find(project => project.id === assignment.projectId)?.name;
      if (!name) {
        throw new Error(`Unknown project ${assignment.projectId}.`);
      }
      for (const row of this.rows.values()) {
        if (row.employeeId === crew.foremanId) {
          const id = `${assignment.id}:crew:${row.id}`;
          this.items.set(id, { assignmentId: assignment.id });
          events.push({
            id, resourceId: row.id, name, startDate: assignment.startTime,
            endDate: assignment.endTime, eventColor: '#174a7e'
          });
        }
      }
      for (const worker of assignment.schedules) {
        const times = effectiveTimes(assignment, worker);
        for (const row of this.rows.values()) {
          if (row.employeeId === worker.employeeId) {
            const id = `${assignment.id}:worker:${worker.id}:${row.id}`;
            this.items.set(id, { assignmentId: assignment.id, workerId: worker.id });
            events.push({
              id, resourceId: row.id, name, startDate: times.startTime,
              endDate: times.endTime, eventColor: '#67b7ef'
            });
          }
        }
      }
    }
    scheduler.resourceStore.data = resources;
    scheduler.eventStore.data = events;
  }

  employeeName(id: number): string {
    const employee = employees.find(value => value.id === id);
    if (!employee) {
      throw new Error(`Unknown employee ${id}.`);
    }
    return employee.name;
  }

  assignmentLabel(assignment: ProjectAssignment): string {
    const project = projects.find(value => value.id === assignment.projectId)?.name;
    const crew = crews.find(value => value.id === assignment.crewId)?.name;
    return `${project} / ${crew} / ${new Date(assignment.startTime).toLocaleString()}`;
  }

  private itemFor(record: SchedulerEventModel): BoardItem {
    const item = this.items.get(String(record.id));
    if (!item) {
      throw new Error('The selected item is no longer available.');
    }
    return item;
  }

  private assignment(id: string): ProjectAssignment {
    const assignment = this.service().get(this.branchCode, id);
    if (!assignment || assignment.isDeleted) {
      throw new Error('The assignment no longer exists.');
    }
    return assignment;
  }

  startProjectDrag(event: DragEvent, projectId: number): void {
    if (this.kiosk) {
      event.preventDefault();
      return;
    }
    this.draggedProjectId = projectId;
    event.dataTransfer?.setData('text/plain', String(projectId));
  }

  dropProject(event: DragEvent): void {
    event.preventDefault();
    if (this.kiosk || !this.scheduler || this.draggedProjectId === undefined) {
      return;
    }
    const projectId = this.draggedProjectId;
    this.draggedProjectId = undefined;
    this.run(() => {
      const record = this.scheduler!.resolveResourceRecord(event.target as HTMLElement);
      const row = record && this.rows.get(String(record.id));
      if (!row?.primary) {
        throw new Error('Drop projects onto a primary foreman row.');
      }
      const start = this.scheduler!.getDateFromXY([event.clientX, event.clientY], 'floor', false, true);
      if (!start) {
        throw new Error('Drop inside the schedule timeline.');
      }
      this.createDraft(projectId, row.crewId, start);
    });
  }

  createDraft(projectId = projects[0].id, crewId = crews[0].id, start = new Date()): void {
    if (this.kiosk) {
      this.error = 'Kiosk is read-only.';
      return;
    }
    start = new Date(start);
    start.setMinutes(0, 0, 0);
    const end = new Date(start.getTime() + 8 * 3600000);
    this.draft = {
      projectId, crewId, startTime: localInput(start.toISOString()), endTime: localInput(end.toISOString()),
      note: '', workers: []
    };
    this.changeCreationCrew();
    this.workerSearch = '';
    this.menu = null;
  }

  changeCreationCrew(): void {
    if (!this.draft || this.draft.id) {
      return;
    }
    const crew = crews.find(value => value.id === this.draft?.crewId);
    this.draft.workers = (crew?.workerIds ?? []).map(id => this.workerDraft(id));
  }

  private workerDraft(employeeId: number): WorkerDraft {
    return { id: crypto.randomUUID(), employeeId, startTime: '', endTime: '', note: '' };
  }

  get availableWorkers(): typeof employees {
    const query = this.workerSearch.trim().toLowerCase();
    return employees.filter(employee => !this.draft?.workers.some(worker => worker.employeeId === employee.id))
      .filter(employee => {
        const crewNames = crews.filter(crew => crew.foremanId === employee.id || crew.workerIds.includes(employee.id))
          .map(crew => crew.name).join(' ');
        return `${employee.name} ${crewNames}`.toLowerCase().includes(query);
      });
  }

  addWorker(employeeId: number): void {
    if (!this.kiosk && this.draft && !this.draft.workers.some(value => value.employeeId === employeeId)) {
      this.draft.workers.push(this.workerDraft(employeeId));
    }
  }

  edit(item: BoardItem): void {
    if (this.kiosk) {
      return;
    }
    this.run(() => {
      const assignment = this.assignment(item.assignmentId);
      this.draft = {
        id: assignment.id, projectId: assignment.projectId, crewId: assignment.crewId,
        startTime: localInput(assignment.startTime), endTime: localInput(assignment.endTime),
        note: assignment.note,
        workers: assignment.schedules.map(worker => ({
          ...worker, startTime: worker.startTime ? localInput(worker.startTime) : '',
          endTime: worker.endTime ? localInput(worker.endTime) : ''
        }))
      };
      this.menu = null;
      this.workerSearch = '';
    });
  }

  save(): void {
    const draft = this.draft;
    if (!draft) {
      return;
    }
    const success = this.mutate(() => {
      const schedules: WorkerSchedule[] = draft.workers.map(worker => ({
        ...worker, startTime: worker.startTime ? utc(worker.startTime) : null,
        endTime: worker.endTime ? utc(worker.endTime) : null
      }));
      const values = {
        projectId: Number(draft.projectId), crewId: draft.crewId,
        startTime: utc(draft.startTime), endTime: utc(draft.endTime), note: draft.note
      };
      if (draft.id) {
        this.service().update(this.branchCode, draft.id, { ...values, schedules });
      } else {
        this.service().create(this.branchCode, {
          ...values, schedules, workerIds: schedules.map(worker => worker.employeeId)
        });
      }
    });
    if (success) {
      this.draft = null;
    }
  }

  openMenu(event: MouseEvent, item?: BoardItem, row?: BoardRow): void {
    if (this.kiosk) {
      return;
    }
    this.menu = {
      x: Math.max(0, Math.min(event.clientX, window.innerWidth - 210)),
      y: Math.max(0, Math.min(event.clientY, window.innerHeight - 190)), item, row
    };
  }

  copy(item: BoardItem): void {
    if (this.kiosk) {
      return;
    }
    this.run(() => {
      this.clipboard = { ...item, projectId: this.assignment(item.assignmentId).projectId };
    });
    this.menu = null;
  }

  paste(row?: BoardRow): void {
    if (this.kiosk || !this.clipboard) {
      return;
    }
    const source = this.clipboard;
    if (source.workerId) {
      this.run(() => {
        const assignment = this.assignment(source.assignmentId);
        const worker = assignment.schedules.find(value => value.id === source.workerId);
        if (!worker) {
          throw new Error('The copied worker no longer exists.');
        }
        this.pasteDraft = { assignmentId: '', employeeId: row?.employeeId ?? worker.employeeId };
      });
    } else {
      this.mutate(() => {
        if (!row?.primary) {
          throw new Error('Paste a crew assignment onto a primary foreman row.');
        }
        this.service().copyAssignment(this.branchCode, source.assignmentId, row.crewId);
      });
    }
    this.menu = null;
  }

  get pasteTargets(): ProjectAssignment[] {
    if (!this.clipboard) {
      return [];
    }
    return this.assignments.filter(value => value.projectId === this.clipboard?.projectId);
  }

  confirmPaste(): void {
    const source = this.clipboard;
    const target = this.pasteDraft;
    if (!source?.workerId || !target) {
      return;
    }
    const workerId = source.workerId;
    if (this.mutate(() => {
      this.service().copyWorker(
        this.branchCode, source.assignmentId, workerId, target.assignmentId, Number(target.employeeId)
      );
    })) {
      this.pasteDraft = null;
    }
  }

  deleteItem(item: BoardItem): void {
    this.mutate(() => {
      if (item.workerId) {
        this.service().deleteWorker(this.branchCode, item.assignmentId, item.workerId);
      } else {
        this.service().delete(this.branchCode, item.assignmentId);
      }
    });
    this.menu = null;
  }

  private finalizeDrop(context: DropContext): void {
    context.async = true;
    const drop = context.dropData.events[0];
    const record = context.eventRecords[0];
    const item = record && this.items.get(String(record.id));
    const row = context.newResource && this.rows.get(String(context.newResource.id));
    context.finalize(false);
    this.mutate(() => {
      if (!item || !drop || !row || context.eventRecords.length !== 1) {
        throw new Error('Move one schedule at a time onto an employee row.');
      }
      if (item.workerId) {
        this.changeTimes(item, drop.startDate, drop.endDate, row.employeeId);
      } else {
        if (!row.primary) {
          throw new Error('Move crew assignments onto primary foreman rows.');
        }
        this.service().move(this.branchCode, item.assignmentId,
          drop.startDate.toISOString(), drop.endDate.toISOString(), row.crewId);
      }
    });
  }

  private changeTimes(item: BoardItem, start: Date, end: Date, employeeId?: number): void {
    const assignment = this.assignment(item.assignmentId);
    if (!item.workerId) {
      this.service().update(this.branchCode, assignment.id, {
        startTime: start.toISOString(), endTime: end.toISOString()
      });
      return;
    }
    const worker = assignment.schedules.find(value => value.id === item.workerId);
    if (!worker) {
      throw new Error('The worker entry no longer exists.');
    }
    const previous = effectiveTimes(assignment, worker);
    this.service().updateWorker(this.branchCode, assignment.id, worker.id, {
      employeeId: employeeId ?? worker.employeeId,
      startTime: +new Date(previous.startTime) === +start ? worker.startTime : start.toISOString(),
      endTime: +new Date(previous.endTime) === +end ? worker.endTime : end.toISOString()
    });
  }

  async toggleMembers(): Promise<void> {
    if (!this.scheduler || this.busy) {
      return;
    }
    this.busy = true;
    try {
      if (this.hidden) {
        await this.scheduler.expandAll();
      } else {
        await this.scheduler.collapseAll();
      }
      this.hidden = !this.hidden;
    } finally {
      this.busy = false;
    }
  }

  changeWeek(delta: number): void {
    this.run(() => {
      this.start.setDate(this.start.getDate() + delta * 7);
      this.end.setDate(this.end.getDate() + delta * 7);
      this.scheduler?.setTimeSpan(this.start, this.end);
      this.reload();
    });
  }

  resetSamples(): void {
    if (this.mutate(() => this.service().reset(this.branchCode))) {
      this.clipboard = null;
    }
  }

  clearPocStorage(): void {
    if (!this.recoveryRequested) {
      this.error = 'Confirm clearing all synthetic POC data first.';
      return;
    }
    if (this.mutate(() => this.service().clearAllPocData())) {
      this.clipboard = null;
      this.recoveryRequested = false;
    }
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    this.scheduler?.destroy();
  }
}
