import { isPlatformBrowser, NgFor, NgIf } from '@angular/common';
import { AfterViewInit, Component, ElementRef, Inject, OnDestroy, PLATFORM_ID, ViewChild } from '@angular/core';
import { DragHelper, Scheduler } from '@bryntum/schedulerpro';

type ProjectDragEvent = Parameters<Exclude<DragHelper['onDrag'], string>>[0];
type ProjectDropEvent = Parameters<Exclude<DragHelper['onDrop'], string>>[0];

interface Project {
  id: number;
  name: string;
  jobs: Job[];
}

interface Job {
  id: number;
  crewId: string;
  foremanId: number;
  workerIds: number[];
  schedules: Schedule[];
}

interface Schedule {
  id: number;
  employeeId: number;
  startDate: Date;
  endDate: Date;
}

interface Employee {
  id: number;
  name: string;
}

interface Crew {
  id: string;
  name: string;
  employeeIds: number[];
}

interface Resource {
  id: number | string;
  name: string;
  children?: Resource[];
  expanded?: boolean;
}

interface ProjectTimeRange {
  startDate: Date;
  endDate: Date;
}

interface PendingSchedule {
  projectId: number;
  projectName: string;
  employeeId: number;
  employeeName: string;
  startDate: string;
  endDate: string;
}

type PreviewDateMapper = (
  xy: [number, number],
  roundingMethod: 'floor' | 'ceil',
  local: false,
  allowOutOfRange: true
) => Date;

export function getProjectTimeRangeFromPreview(
  getDateFromXY: PreviewDateMapper,
  rect: Pick<DOMRect, 'left' | 'right' | 'top'>
): ProjectTimeRange {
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

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [NgFor, NgIf],
  templateUrl: './app.component.html',
  styleUrls: ['./app.component.scss']
})
export class AppComponent implements AfterViewInit, OnDestroy {
  @ViewChild('projectList', { static: true })
  private projectList!: ElementRef<HTMLDivElement>;

  @ViewChild('schedulerHost', { static: true })
  private schedulerHost!: ElementRef<HTMLDivElement>;

  readonly employees: Employee[] = [
    { id: 1, name: 'Bob' },
    { id: 2, name: 'Alice' },
    { id: 3, name: 'John' }
  ];

  private readonly crews: Crew[] = [
    { id: 'north-crew', name: 'North Crew', employeeIds: [1, 2] },
    { id: 'south-crew', name: 'South Crew', employeeIds: [3] }
  ];

  readonly projects: Project[] = [
    {
      id: 101,
      name: 'Kitchen Remodel',
      jobs: [
        { id: 1001, crewId: 'north-crew', foremanId: 1, workerIds: [2], schedules: [] },
        { id: 1002, crewId: 'south-crew', foremanId: 3, workerIds: [], schedules: [] }
      ]
    },
    {
      id: 102,
      name: 'Roof Repair',
      jobs: [
        { id: 2001, crewId: 'north-crew', foremanId: 1, workerIds: [2], schedules: [] },
        { id: 2002, crewId: 'south-crew', foremanId: 3, workerIds: [], schedules: [] }
      ]
    },
    {
      id: 103,
      name: 'Electrical Upgrade',
      jobs: [
        { id: 3001, crewId: 'north-crew', foremanId: 1, workerIds: [2], schedules: [] },
        { id: 3002, crewId: 'south-crew', foremanId: 3, workerIds: [], schedules: [] }
      ]
    }
  ];

  private readonly resources: Resource[] = this.crews.map(crew => ({
    id: crew.id,
    name: crew.name,
    expanded: true,
    children: crew.employeeIds.map(employeeId => {
      const employee = this.employees.find(item => item.id === employeeId);
      if (!employee) {
        throw new Error(`Employee ${employeeId} is missing from crew ${crew.id}`);
      }
      return { id: employee.id, name: employee.name };
    })
  }));

  private scheduler?: Scheduler;
  private projectDrag?: DragHelper;
  private draggedProjectTimeRange: ProjectTimeRange | null = null;
  private nextScheduleId = 1;
  pendingSchedule: PendingSchedule | null = null;
  private readonly weekViewPreset = {
    base: 'weekAndDay',
    timeResolution: { unit: 'minute' as const, increment: 15 }
  };

  constructor(@Inject(PLATFORM_ID) private readonly platformId: object) {}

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
      enableDeleteKey: false,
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
        eventCopyPaste: false,
        eventEdit: false,
        eventMenu: false,
        headerMenu: false,
        resourceMenu: false,
        rowCopyPaste: false,
        scheduleMenu: false,
        simpleEventEdit: false
      },
      resources: this.resources,
      events: []
    });

    this.projectDrag = new DragHelper({
      outerElement: this.projectList.nativeElement.closest('.container') as HTMLElement,
      targetSelector: '.project-card',
      dropTargetSelector: '.b-sch-timeaxis-cell',
      cloneTarget: true,
      constrain: false,
      listeners: {
        drag: ({ context }: ProjectDragEvent) => {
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
          const employee = resource && this.employees.find(item => item.id === resource.id);
          const timeRange = this.draggedProjectTimeRange;

          this.draggedProjectTimeRange = null;

          if (!context.valid || !project || !employee || !timeRange) {
            return;
          }

          this.openScheduleConfirmation(project, employee, timeRange);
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
    employee: Employee,
    timeRange: ProjectTimeRange
  ): void {
    this.pendingSchedule = {
      projectId: project.id,
      projectName: project.name,
      employeeId: employee.id,
      employeeName: employee.name,
      startDate: toDateTimeLocal(timeRange.startDate),
      endDate: toDateTimeLocal(timeRange.endDate)
    };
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
    const employee = this.employees.find(item => item.id === pending.employeeId);
    if (!project || !employee) {
      throw new Error('The project or employee for this schedule no longer exists');
    }

    const job = getLatestJobForProject(project);
    if (!job) {
      throw new Error(`Project ${project.id} has no job to schedule`);
    }

    const schedule: Schedule = {
      id: this.nextScheduleId,
      employeeId: employee.id,
      startDate: new Date(pending.startDate),
      endDate: new Date(pending.endDate)
    };

    this.scheduler.eventStore.add({
      id: schedule.id,
      name: project.name,
      startDate: schedule.startDate,
      endDate: schedule.endDate,
      resourceId: employee.id
    });
    job.schedules.push(schedule);
    this.nextScheduleId++;
    this.pendingSchedule = null;
  }

  cancelSchedule(): void {
    this.pendingSchedule = null;
  }

  resetZoom(): void {
    if (this.scheduler) {
      const { startDate, endDate } = this.getCurrentWeek();
      this.scheduler.viewPreset = this.weekViewPreset;
      this.scheduler.setTimeSpan(startDate, endDate);
      this.scheduler.scrollToDate(startDate, { block: 'start', animate: false });
    }
  }

  private getCurrentWeek(): { startDate: Date; endDate: Date } {
    const startDate = new Date();
    startDate.setHours(0, 0, 0, 0);
    startDate.setDate(startDate.getDate() - startDate.getDay());

    const endDate = new Date(startDate);
    endDate.setDate(endDate.getDate() + 7);
    return { startDate, endDate };
  }

  ngOnDestroy(): void {
    this.projectDrag?.destroy();
    this.scheduler?.destroy();
  }
}
