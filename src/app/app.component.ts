import { DatePipe, isPlatformBrowser, NgFor, NgIf } from '@angular/common';
import { AfterViewInit, Component, ElementRef, Inject, OnDestroy, PLATFORM_ID, ViewChild } from '@angular/core';
import { DragHelper, Model, Scheduler, SchedulerEventModel, SchedulerResourceModel, Toast } from '@bryntum/schedulerpro';

type ProjectDragEvent = Parameters<Exclude<DragHelper['onDrag'], string>>[0];
type ProjectDropEvent = Parameters<Exclude<DragHelper['onDrop'], string>>[0];

interface Project {
  id: number;
  name: string;
  jobs: Job[];
}

interface Job {
  id: number;
  crew: Crew;
  schedules: Schedule[];
}

interface Schedule {
  id: number;
  employee: Employee;
  startDate: Date;
  endDate: Date;
}

interface Employee {
  id: number;
  name: string;
}

interface Worker extends Employee {}
interface Foreman extends Employee {}

interface Crew {
  id: string;
  foreman: Foreman;
  workers: Worker[];
}

interface WorkerOption {
  worker: Worker;
  crewName: string;
}

interface Resource {
  id: number | string;
  name: string;
  cls?: string;
  children?: Resource[];
  expanded?: boolean;
}

interface ProjectTimeRange {
  startDate: Date;
  endDate: Date;
}

interface CoverageWarning extends ProjectTimeRange {
  scheduleId: number;
  projectName: string;
  employeeName: string;
}

export function getUncoveredTimeRanges(
  worker: ProjectTimeRange,
  foremen: readonly ProjectTimeRange[]
): ProjectTimeRange[] {
  const end = worker.endDate.getTime();
  let cursor = worker.startDate.getTime();
  const gaps: ProjectTimeRange[] = [];
  const coverage = foremen
    .map(range => ({
      start: Math.max(cursor, range.startDate.getTime()),
      end: Math.min(end, range.endDate.getTime())
    }))
    .filter(range => range.end > range.start)
    .sort((a, b) => a.start - b.start);

  for (const range of coverage) {
    if (range.start > cursor) {
      gaps.push({ startDate: new Date(cursor), endDate: new Date(range.start) });
    }
    cursor = Math.max(cursor, range.end);
  }
  if (cursor < end) {
    gaps.push({ startDate: new Date(cursor), endDate: new Date(end) });
  }
  return gaps;
}

interface ProjectTimeRecord {
  id: number | string;
  startDate: Date | string;
  endDate: Date | string;
}

interface ScheduleClipboardEvent {
  eventRecords: SchedulerEventModel[];
  entityName: string;
}

interface SchedulePasteEvent extends ScheduleClipboardEvent {
  pastedEventRecords: SchedulerEventModel[];
  resourceRecord: SchedulerResourceModel;
  isCut: boolean;
}

interface PendingSchedule {
  projectId: number;
  projectName: string;
  foreman: Foreman;
  selectedWorkerIds: Set<number>;
  addedWorkerIds: Set<number>;
  workerSearchQuery: string;
  workerDropdownOpen: boolean;
  startDate: string;
  endDate: string;
}

type PreviewDateMapper = (
  xy: [number, number],
  roundingMethod: 'floor' | 'ceil',
  local: false,
  allowOutOfRange: true
) => Date;

export function getProjectTimeRangeFromPreview(getDateFromXY: PreviewDateMapper, rect: Pick<DOMRect, 'left' | 'right' | 'top'>): ProjectTimeRange {
  return {
    startDate: getDateFromXY([rect.left, rect.top], 'floor', false, true),
    endDate: getDateFromXY([rect.right, rect.top], 'ceil', false, true)
  };
}

export function getLatestJobForProject(project: Project): Job | undefined {
  return project.jobs.reduce<Job | undefined>(
    (latest, job) => !latest || job.id > latest.id ? job : latest,
    undefined
  );
}

function toDateTimeLocal(date: Date): string {
  const pad = (value: number): string => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` +
    `T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function captureProjectTimes(
  eventRecords: readonly ProjectTimeRecord[]
): Map<number | string, ProjectTimeRange> {
  return new Map(eventRecords.map(event => [
    event.id,
    {
      startDate: new Date(event.startDate),
      endDate: new Date(event.endDate)
    }
  ]));
}

export function restoreProjectTimes(
  eventRecords: readonly ProjectTimeRecord[],
  pastedEventRecords: readonly ProjectTimeRecord[],
  copiedTimes: ReadonlyMap<number | string, ProjectTimeRange>
): void {
  pastedEventRecords.forEach((pastedEvent, index) => {
    const sourceEvent = eventRecords[index];
    if (sourceEvent) {
      const copiedTime = copiedTimes.get(sourceEvent.id);
      if (copiedTime) {
        pastedEvent.startDate = new Date(copiedTime.startDate);
        pastedEvent.endDate = new Date(copiedTime.endDate);
      }
    }
  });
}

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [DatePipe, NgFor, NgIf],
  templateUrl: './app.component.html',
  styleUrls: ['./app.component.scss']
})
export class AppComponent implements AfterViewInit, OnDestroy {
  @ViewChild('projectList', { static: true })
  private projectList!: ElementRef<HTMLDivElement>;

  @ViewChild('schedulerHost', { static: true })
  private schedulerHost!: ElementRef<HTMLDivElement>;

  readonly crews: Crew[] = [
    {
      id: 'north-crew',
      foreman: { id: 1, name: 'Bob' },
      workers: [{ id: 2, name: 'Alice' }]
    },
    {
      id: 'south-crew',
      foreman: { id: 3, name: 'John' },
      workers: []
    },
    {
      id: 'crew-3',
      foreman: { id: 6, name: 'Maria' },
      workers: [
        { id: 7, name: 'Noah' },
        { id: 8, name: 'Olivia' }
      ]
    },
    {
      id: 'crew-4',
      foreman: { id: 9, name: 'David' },
      workers: [
        { id: 10, name: 'Ethan' },
        { id: 11, name: 'Sophia' },
        { id: 12, name: 'Lucas' }
      ]
    },
    {
      id: 'crew-5',
      foreman: { id: 13, name: 'Sarah' },
      workers: [
        { id: 14, name: 'Mason' }
      ]
    }
  ];

  readonly employees: Employee[] = this.crews.flatMap(crew => [
    crew.foreman,
    ...crew.workers
  ]);

  readonly projects: Project[] = [
    {
      id: 101,
      name: 'Kitchen Remodel',
      jobs: [
        { id: 1001, crew: this.crews[0], schedules: [] },
        { id: 1002, crew: this.crews[1], schedules: [] }
      ]
    },
    {
      id: 102,
      name: 'Roof Repair',
      jobs: [
        { id: 2001, crew: this.crews[0], schedules: [] },
        { id: 2002, crew: this.crews[1], schedules: [] }
      ]
    },
    {
      id: 103,
      name: 'Electrical Upgrade',
      jobs: [
        { id: 3001, crew: this.crews[0], schedules: [] },
        { id: 3002, crew: this.crews[1], schedules: [] }
      ]
    }
  ];

  private readonly resources: Resource[] = this.crews.map(crew => ({
    id: crew.foreman.id,
    name: `${crew.foreman.name}'s Crew`,
    cls: 'foreman-resource',
    expanded: true,
    children: crew.workers.length ? crew.workers.map(employee => ({
      id: employee.id,
      name: employee.name
    })) : undefined
  }));

  private scheduler?: Scheduler;
  private projectDrag?: DragHelper;
  private draggedProjectTimeRange: ProjectTimeRange | null = null;
  private nextScheduleId = 1;
  private copiedTimes = new Map<number | string, ProjectTimeRange>();
  private copiedSchedules = new Map<number | string, { project: Project; job: Job }>();
  pendingSchedule: PendingSchedule | null = null;
  coverageWarnings: CoverageWarning[] = [];
  crewMembersHidden = false;
  crewTogglePending = false;
  private uncoveredRanges = new Map<number | string, ProjectTimeRange[]>();
  private coverageUpdateQueued = false;
  private destroyed = false;
  private readonly weekViewPreset = {
    base: 'weekAndDay',
    timeResolution: { unit: 'minute' as const, increment: 15 }
  };

  constructor(@Inject(PLATFORM_ID) private readonly platformId: object) {}

  async toggleCrewMembers(): Promise<void> {
    if (!this.scheduler || this.crewTogglePending) {
      return;
    }

    this.crewTogglePending = true;
    try {
      if (this.crewMembersHidden) {
        await this.scheduler.expandAll();
      } else {
        await this.scheduler.collapseAll();
      }
      this.crewMembersHidden = !this.crewMembersHidden;
    } finally {
      this.crewTogglePending = false;
    }
  }

  ngAfterViewInit(): void {
    if (!isPlatformBrowser(this.platformId)) {
      return;
    }

    const { startDate, endDate } = this.getCurrentWeek();

    this.scheduler = new Scheduler({
      appendTo: this.schedulerHost.nativeElement,
      startDate,
      endDate,
      viewPreset: this.weekViewPreset,
      snap: true,
      rowHeight: 64,
      enableDeleteKey: true,
      createEventOnDblClick: false,
      project: {
        onDataReady: () => this.queueCoverageUpdate()
      },
      eventRenderer: ({ eventRecord, renderData }) => {
        const scheduler = this.scheduler;
        if (scheduler) {
          const visibleStart = Math.max(new Date(eventRecord.startDate).getTime(), scheduler.startDate.getTime());
          const visibleEnd = Math.min(new Date(eventRecord.endDate).getTime(), scheduler.endDate.getTime());
          const left = scheduler.getCoordinateFromDate(visibleStart);
          const width = scheduler.getCoordinateFromDate(visibleEnd) - left;
          for (const range of this.uncoveredRanges.get(eventRecord.id) ?? []) {
            const start = Math.max(visibleStart, range.startDate.getTime());
            const end = Math.min(visibleEnd, range.endDate.getTime());
            if (start >= end || width <= 0) {
              continue;
            }
            renderData.children.push({
              tag: 'span',
              className: 'schedule-coverage-gap',
              style: {
                left: `${100 * (scheduler.getCoordinateFromDate(start) - left) / width}%`,
                width: `${100 * (scheduler.getCoordinateFromDate(end) - scheduler.getCoordinateFromDate(start)) / width}%`
              },
              title: `No foreman on this project: ${range.startDate.toLocaleString()} - ${range.endDate.toLocaleString()}`,
              children: [{ tag: 'span', className: 'schedule-coverage-hazard', text: '\u26a0\ufe0f' }]
            });
          }
        }
        return { tag: 'span', className: 'schedule-project-label', text: eventRecord.name };
      },
      columns: [{
        type: 'tree',
        text: 'Resource',
        field: 'name',
        width: 220
      }],
      features: {
        tree: true,
        cellCopyPaste: false,
        cellMenu: false,
        eventDragCreate: false,
        eventCopyPaste: true,
        eventEdit: {
          showRecurringUI: false,
          items: {
            nameField: { label: 'Project', readOnly: true },
            resourceField: { label: 'Employee', required: true, multiSelect: false }
          }
        },
        eventMenu: {
          items: {
            unassignEvent: false
          }
        },
        headerMenu: false,
        resourceMenu: false,
        rowCopyPaste: false,
        scheduleMenu: {
          items: {
            addEvent: false
          },
          processItems: ({ resourceRecord }: { resourceRecord: SchedulerResourceModel }) =>
            this.employees.some(employee => employee.id === resourceRecord.id)
        },
        simpleEventEdit: false
      },
      listeners: {
        copy: ({ eventRecords, entityName }: ScheduleClipboardEvent) => {
          if (entityName !== 'event') {
            return;
          }
          this.copiedTimes = captureProjectTimes(eventRecords);
          this.copiedSchedules.clear();
          for (const event of eventRecords) {
            const owner = this.findScheduleOwner(event.id);
            if (!owner) {
              throw new Error(`Schedule ${event.id} has no owning job`);
            }
            this.copiedSchedules.set(event.id, owner);
          }
        },
        beforePaste: ({ eventRecords, resourceRecord, entityName }: SchedulePasteEvent) => {
          if (entityName !== 'event') {
            return false;
          }
          if (!this.employees.some(employee => employee.id === resourceRecord.id)) {
            Toast.show('Schedules can only be pasted onto employee rows.');
            return false;
          }
          if (eventRecords.some(event => !this.copiedSchedules.has(event.id))) {
            Toast.show('Copy a schedule from this board before pasting.');
            return false;
          }
          return true;
        },
        paste: (event: SchedulePasteEvent) => this.onSchedulePaste(event)
      },
      resources: this.resources,
      events: []
    });

    this.scheduler.eventStore.on({
      change: () => this.queueCoverageUpdate(),
      remove: ({ records }: { records: Model[] }) => {
        const removedIds = new Set(records.map(record => record.id));
        for (const project of this.projects) {
          for (const job of project.jobs) {
            job.schedules = job.schedules.filter(schedule => !removedIds.has(schedule.id));
          }
        }
      }
    });
    this.scheduler.assignmentStore.on({ change: () => this.queueCoverageUpdate() });

    this.projectDrag = new DragHelper({
      outerElement: this.projectList.nativeElement.closest('.container') as HTMLElement,
      targetSelector: '.project-card',
      dropTargetSelector: '.b-sch-timeaxis-cell',
      cloneTarget: true,
      constrain: false,
      listeners: {
        drag: ({ context }: ProjectDragEvent) => {
          const resource = this.scheduler?.resolveResourceRecord(context.target);
          context.valid = Boolean(resource && this.crews.some(crew => crew.foreman.id === resource.id));
          if (this.scheduler) {
            this.draggedProjectTimeRange = getProjectTimeRangeFromPreview(
              this.scheduler.getDateFromXY.bind(this.scheduler),
              context.element.getBoundingClientRect()
            );
          } else {
            this.draggedProjectTimeRange = null;
          }
        },
        drop: ({ context }: ProjectDropEvent) => {
          const projectId = Number(context.element.dataset['projectId']);
          const project = this.projects.find(item => item.id === projectId);
          const resource = this.scheduler?.resolveResourceRecord(context.target);
          const crew = resource && this.crews.find(item => item.foreman.id === resource.id);
          const timeRange = this.draggedProjectTimeRange;

          this.draggedProjectTimeRange = null;

          if (!context.valid || !project || !crew || !timeRange) {
            return;
          }

          this.openScheduleConfirmation(project, crew.foreman, timeRange);
        }
      }
    });
  }

  get isPendingScheduleValid(): boolean {
    if (!this.pendingSchedule) {
      return false;
    }

    const startDate = new Date(this.pendingSchedule.startDate);
    const endDate = new Date(this.pendingSchedule.endDate);
    return !Number.isNaN(startDate.getTime()) &&
      !Number.isNaN(endDate.getTime()) &&
      startDate < endDate;
  }

  openScheduleConfirmation(
    project: Project,
    foreman: Foreman,
    timeRange: ProjectTimeRange
  ): void {
    const crew = this.crews.find(item => item.foreman.id === foreman.id);
    if (!crew) {
      Toast.show('Projects can only be dropped onto foreman rows.');
      return;
    }
    this.pendingSchedule = {
      projectId: project.id,
      projectName: project.name,
      foreman: crew.foreman,
      selectedWorkerIds: new Set(crew.workers.map(worker => worker.id)),
      addedWorkerIds: new Set(),
      workerSearchQuery: '',
      workerDropdownOpen: false,
      startDate: toDateTimeLocal(timeRange.startDate),
      endDate: toDateTimeLocal(timeRange.endDate)
    };
  }

  changeScheduleForeman(event: Event): void {
    const crew = this.crews.find(item =>
      item.foreman.id === Number((event.target as HTMLSelectElement).value)
    );
    if (!crew || !this.pendingSchedule) {
      throw new Error('A valid foreman is required to schedule a project');
    }
    this.pendingSchedule.foreman = crew.foreman;
    this.pendingSchedule.workerSearchQuery = '';
    this.pendingSchedule.workerDropdownOpen = false;
    this.pendingSchedule.selectedWorkerIds = new Set(crew.workers.map(worker => worker.id));
    this.pendingSchedule.addedWorkerIds.clear();
  }

  get scheduleCrew(): Crew | undefined {
    return this.crews.find(crew => crew.foreman.id === this.pendingSchedule?.foreman.id);
  }

  private get otherCrewWorkers(): WorkerOption[] {
    return this.crews
      .filter(crew => crew.foreman.id !== this.pendingSchedule?.foreman.id)
      .flatMap(crew => crew.workers.map(worker => ({
        worker,
        crewName: `${crew.foreman.name}'s Crew`
      })));
  }

  get otherWorkerOptions(): WorkerOption[] {
    const query = this.pendingSchedule?.workerSearchQuery.trim().toLocaleLowerCase() ?? '';
    return this.otherCrewWorkers.filter(option =>
      `${option.worker.name} ${option.crewName}`.toLocaleLowerCase().includes(query));
  }

  get addedOtherWorkers(): WorkerOption[] {
    return this.otherCrewWorkers.filter(option => this.pendingSchedule?.addedWorkerIds.has(option.worker.id));
  }

  trackWorkerOption(index: number, option: { worker: Worker }): number {
    return option.worker.id;
  }

  updateWorkerSearch(event: Event): void {
    if (this.pendingSchedule) {
      this.pendingSchedule.workerSearchQuery = (event.target as HTMLInputElement).value;
      this.pendingSchedule.workerDropdownOpen = true;
    }
  }

  closeWorkerDropdownOnFocusOut(event: FocusEvent): void {
    if (this.pendingSchedule && event.currentTarget instanceof HTMLElement &&
        !(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))) {
      this.pendingSchedule.workerDropdownOpen = false;
    }
  }

  toggleScheduleWorker(worker: Worker): void {
    if (!this.pendingSchedule) {
      throw new Error('No schedule is being confirmed');
    }
    if (!this.pendingSchedule.selectedWorkerIds.has(worker.id)) {
      this.pendingSchedule.selectedWorkerIds.add(worker.id);
      if (!this.scheduleCrew?.workers.some(item => item.id === worker.id)) {
        this.pendingSchedule.addedWorkerIds.add(worker.id);
      }
    } else {
      this.pendingSchedule.selectedWorkerIds.delete(worker.id);
    }
  }

  updateScheduleDate(event: Event, field: 'startDate' | 'endDate'): void {
    if (this.pendingSchedule) {
      this.pendingSchedule[field] = (event.target as HTMLInputElement).value;
    }
  }

  confirmSchedule(): void {
    const pending = this.pendingSchedule;
    if (!pending || !this.scheduler || !this.isPendingScheduleValid) {
      return;
    }

    const project = this.projects.find(item => item.id === pending.projectId);
    const crew = this.crews.find(item => item.foreman.id === pending.foreman.id);
    if (!project || !crew) {
      throw new Error('The project or foreman for this schedule no longer exists');
    }

    const job = getLatestJobForProject(project);
    if (!job) {
      throw new Error(`Project ${project.id} has no job to schedule`);
    }

    const workers = this.crews.flatMap(item => item.workers);
    const selectedWorkers = [...pending.selectedWorkerIds].map(id => {
      const worker = workers.find(item => item.id === id);
      if (!worker) {
        throw new Error(`Selected worker ${id} no longer exists`);
      }
      return worker;
    });
    const schedules: Schedule[] = [crew.foreman, ...selectedWorkers].map((employee, index) => ({
      id: this.nextScheduleId + index,
      employee,
      startDate: new Date(pending.startDate),
      endDate: new Date(pending.endDate)
    }));

    this.scheduler.eventStore.add(schedules.map(schedule => ({
      id: schedule.id,
      name: project.name,
      startDate: schedule.startDate,
      endDate: schedule.endDate,
      resourceId: schedule.employee.id
    })));
    job.schedules.push(...schedules);
    this.nextScheduleId += schedules.length;
    this.pendingSchedule = null;
    this.queueCoverageUpdate();
  }

  cancelSchedule(): void {
    this.pendingSchedule = null;
  }

  private findScheduleOwner(id: number | string): { project: Project; job: Job } | undefined {
    for (const project of this.projects) {
      const job = project.jobs.find(item => item.schedules.some(schedule => schedule.id === id));
      if (job) {
        return { project, job };
      }
    }
    return undefined;
  }

  private onSchedulePaste({
    eventRecords,
    pastedEventRecords,
    resourceRecord,
    isCut,
    entityName
  }: SchedulePasteEvent): void {
    if (entityName !== 'event') {
      return;
    }
    const employee = this.employees.find(item => item.id === resourceRecord.id);
    if (!employee) {
      throw new Error('The employee for the pasted schedule no longer exists');
    }

    restoreProjectTimes(eventRecords, pastedEventRecords, this.copiedTimes);
    pastedEventRecords.forEach((event, index) => {
      const source = eventRecords[index];
      const owner = this.copiedSchedules.get(source.id);
      if (!owner) {
        throw new Error(`Schedule ${source.id} has no copied job`);
      }
      const existing = isCut
        ? owner.job.schedules.find(schedule => schedule.id === source.id)
        : undefined;
      if (isCut && !existing) {
        throw new Error(`Cut schedule ${source.id} no longer exists`);
      }
      const values = {
        employee,
        startDate: new Date(event.startDate),
        endDate: new Date(event.endDate)
      };
      const schedule: Schedule = existing
        ? Object.assign(existing, values)
        : { id: this.nextScheduleId++, ...values };
      event.set({ id: schedule.id, name: owner.project.name });
      if (!existing) {
        owner.job.schedules.push(schedule);
      }
    });
    this.queueCoverageUpdate();
  }

  private queueCoverageUpdate(): void {
    if (this.coverageUpdateQueued || this.destroyed) {
      return;
    }
    this.coverageUpdateQueued = true;
    queueMicrotask(() => {
      this.coverageUpdateQueued = false;
      if (!this.destroyed) {
        this.updateForemanCoverage();
      }
    });
  }

  private updateForemanCoverage(): void {
    const scheduler = this.scheduler;
    if (!scheduler) {
      return;
    }
    const foremanIds = new Set(this.crews.map(crew => crew.foreman.id));
    const uncovered = new Map<number | string, ProjectTimeRange[]>();
    const warnings: CoverageWarning[] = [];
    for (const project of this.projects) {
      const schedules = project.jobs.flatMap(job => job.schedules);
      for (const schedule of schedules) {
        const record = scheduler.eventStore.getById(schedule.id);
        if (!(record instanceof SchedulerEventModel)) {
          continue;
        }
        const employee = this.employees.find(item => item.id === record.resourceId);
        if (!employee) {
          throw new Error(`Schedule ${schedule.id} is assigned to an unknown employee`);
        }
        schedule.employee = employee;
        schedule.startDate = new Date(record.startDate);
        schedule.endDate = new Date(record.endDate);
      }
      const foremen = schedules.filter(schedule => foremanIds.has(schedule.employee.id));
      for (const schedule of schedules) {
        if (foremanIds.has(schedule.employee.id)) {
          continue;
        }
        const gaps = getUncoveredTimeRanges(schedule, foremen);
        if (gaps.length) {
          uncovered.set(schedule.id, gaps);
          warnings.push(...gaps.map(range => ({
            ...range,
            scheduleId: schedule.id,
            projectName: project.name,
            employeeName: schedule.employee.name
          })));
        }
      }
    }
    const changed = JSON.stringify(warnings) !== JSON.stringify(this.coverageWarnings);
    this.uncoveredRanges = uncovered;
    this.coverageWarnings = warnings;
    if (changed) {
      scheduler.refreshRows();
    }
  }

  resetZoom(): void {
    if (this.scheduler) {
      const { startDate, endDate } = this.getCurrentWeek();
      this.scheduler.viewPreset = this.weekViewPreset;
      this.scheduler.setTimeSpan(startDate, endDate);
      this.scheduler.scrollToDate(startDate, { block: 'start', animate: false });
    }
  }

  private getCurrentWeek(): ProjectTimeRange {
    const startDate = new Date();
    startDate.setHours(0, 0, 0, 0);
    startDate.setDate(startDate.getDate() - startDate.getDay());

    const endDate = new Date(startDate);
    endDate.setDate(endDate.getDate() + 7);
    return { startDate, endDate };
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    this.projectDrag?.destroy();
    this.scheduler?.destroy();
  }
}
