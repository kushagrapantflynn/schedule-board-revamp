import { isPlatformBrowser } from '@angular/common';
import { AfterViewInit, Component, ElementRef, Inject, OnDestroy, PLATFORM_ID, ViewChild } from '@angular/core';
import { DragHelper } from '@bryntum/core-community';
import '@bryntum/grid-community';
import { Scheduler } from '@bryntum/scheduler-community';

interface Project {
  id: number;
  name: string;
}

interface Resource {
  id: number | string;
  name: string;
  children?: Resource[];
  expanded?: boolean;
}

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [],
  templateUrl: './app.component.html',
  styleUrl: './app.component.scss'
})
export class AppComponent implements AfterViewInit, OnDestroy {
  @ViewChild('projectList', { static: true })
  private projectList!: ElementRef<HTMLDivElement>;

  @ViewChild('schedulerHost', { static: true })
  private schedulerHost!: ElementRef<HTMLDivElement>;

  readonly projects: Project[] = [
    { id: 101, name: 'Kitchen Remodel' },
    { id: 102, name: 'Roof Repair' },
    { id: 103, name: 'Electrical Upgrade' }
  ];

  private readonly resources: Resource[] = [
    {
      id: 'north-crew',
      name: 'North Crew',
      expanded: true,
      children: [
        { id: 1, name: 'Bob' },
        { id: 2, name: 'Alice' }
      ]
    },
    {
      id: 'south-crew',
      name: 'South Crew',
      expanded: true,
      children: [{ id: 3, name: 'John' }]
    }
  ];

  private scheduler?: Scheduler;
  private projectDrag?: DragHelper;
  private draggedStartDate: Date | null = null;

  constructor(@Inject(PLATFORM_ID) private readonly platformId: object) {}

  ngAfterViewInit(): void {
    if (!isPlatformBrowser(this.platformId)) {
      return;
    }

    const startDate = new Date();
    startDate.setHours(0, 0, 0, 0);
    startDate.setDate(startDate.getDate() - startDate.getDay());

    const endDate = new Date(startDate);
    endDate.setDate(endDate.getDate() + 7);

    this.scheduler = new Scheduler({
      appendTo: this.schedulerHost.nativeElement,
      startDate,
      endDate,
      viewPreset: 'weekAndDay',
      timeResolution: { unit: 'minute', increment: 15 },
      snap: true,
      rowHeight: 64,
      columns: [{ text: 'Resource', field: 'name', width: 180, tree: true }],
      features: { tree: true },
      resources: this.resources,
      events: []
    });

    this.projectDrag = new DragHelper({
      target: this.projectList.nativeElement,
      outerElement: this.schedulerHost.nativeElement.closest('.container') as HTMLElement,
      targetSelector: '.project-card',
      dropTargetSelector: '.b-sch-time-axis-cell',
      cloneTarget: true,
      constrain: false,
      listeners: {
        drag: ({ context, event }) => {
          this.draggedStartDate = this.scheduler?.getDateFromDomEvent(event, 'floor') ?? null;
          const resource = this.scheduler?.resolveResourceRecord(context.target);

          if (resource && !resource.isLeaf) {
            context.valid = false;
          }
        },
        drop: ({ context }) => {
          const projectId = Number(context.element.dataset['projectId']);
          const project = this.projects.find(item => item.id === projectId);
          const resource = this.scheduler?.resolveResourceRecord(context.target);
          const startDate = this.draggedStartDate;

          this.draggedStartDate = null;

          if (!context.valid || !project || !resource?.isLeaf || !startDate) {
            return;
          }

          const endDate = new Date(startDate);
          endDate.setDate(endDate.getDate() + 1);

          this.scheduler?.eventStore.add({
            name: project.name,
            startDate,
            endDate,
            resourceId: resource.id
          });
        }
      }
    });
  }

  ngOnDestroy(): void {
    this.projectDrag?.destroy();
    this.scheduler?.destroy();
  }
}
