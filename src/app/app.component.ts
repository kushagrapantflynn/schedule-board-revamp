import { isPlatformBrowser, NgFor, NgIf } from '@angular/common';
import { AfterViewInit, Component, ElementRef, Inject, OnDestroy, PLATFORM_ID, ViewChild } from '@angular/core';
import { DragHelper, Model, Scheduler } from '@bryntum/schedulerpro';

type ProjectDragEvent = Parameters<Exclude<DragHelper['onDrag'], string>>[0];
type ProjectDropEvent = Parameters<Exclude<DragHelper['onDrop'], string>>[0];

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

interface Person {
  id: number | string;
  name: string;
}

interface ProjectTimeRecord {
  id: number | string;
  startDate: Date;
  endDate: Date;
}

interface ProjectTimeRange {
  startDate: Date;
  endDate: Date;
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

export function getProjectAssignmentResourceIds(
  resourceId: number | string,
  resources: readonly Resource[]
): (number | string)[] {
  const findResource = (items: readonly Resource[]): Resource | undefined => {
    for (const resource of items) {
      if (resource.id === resourceId) {
        return resource;
      }

      const childResource = resource.children && findResource(resource.children);
      if (childResource) {
        return childResource;
      }
    }

    return undefined;
  };

  const getLeafResourceIds = (resource: Resource): (number | string)[] =>
    resource.children?.length
      ? resource.children.flatMap(getLeafResourceIds)
      : [resource.id];

  const resource = findResource(resources);
  return resource ? getLeafResourceIds(resource) : [];
}

function getPeople(resources: readonly Resource[]): Person[] {
  return resources.flatMap(resource =>
    resource.children?.length
      ? getPeople(resource.children)
      : [{ id: resource.id, name: resource.name }]
  );
}

export function filterPeopleToAdd(
  people: readonly Person[],
  searchText: string,
  isAlreadyInCrew: (personId: number | string) => boolean
): Person[] {
  const query = searchText.trim().toLocaleLowerCase();
  return people.filter(person =>
    !isAlreadyInCrew(person.id) && person.name.toLocaleLowerCase().includes(query)
  );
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

  private readonly people = getPeople(this.resources);
  private readonly crewMemberships = new Map(
    this.resources.map(crew => [
      crew.id,
      new Set(getProjectAssignmentResourceIds(crew.id, this.resources))
    ])
  );
  private scheduler?: Scheduler;
  private projectDrag?: DragHelper;
  private draggedProjectTimeRange: ProjectTimeRange | null = null;
  private copiedProjectTimes = new Map<number | string, ProjectTimeRange>();
  private nextCrewMembershipId = 1;
  activeCrewId: number | string | null = null;
  activeCrewName = '';
  crewSearchQuery = '';
  crewPickerPosition = { left: 0, top: 0 };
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
      columns: [{
        type: 'tree',
        text: 'Resource',
        field: 'name',
        width: 220,
        renderer: ({ record }: { record: Model }) => {
          const crew = this.resources.find(resource => resource.id === record.id);
          const name = String(record.get('name'));
          if (record.isLeaf || !crew) {
            return name;
          }

          return {
            tag: 'span',
            className: 'crew-name-content',
            children: [
              { tag: 'span', text: name },
              {
                tag: 'button',
                className: 'crew-add-button',
                type: 'button',
                text: '+',
                'aria-label': `Add a person to ${name}`,
                title: `Add a person to ${name}`
              }
            ]
          };
        }
      }],
      features: {
        tree: true,
        eventCopyPaste: true
      },
      listeners: {
        cellClick: ({
          record,
          target,
          event
        }: {
          record: Model;
          target: HTMLElement;
          event: MouseEvent;
        }) => {
          const crew = this.resources.find(resource => resource.id === record.id);
          const addButton = target.closest('.crew-add-button');
          if (crew && !record.isLeaf && addButton instanceof HTMLElement) {
            this.openCrewPeoplePicker(record.id, crew.name, addButton);
            event.preventDefault();
          }
        },
        copy: ({ eventRecords }: { eventRecords: ProjectTimeRecord[] }) => {
          this.copiedProjectTimes = captureProjectTimes(eventRecords);
        },
        paste: ({
          eventRecords,
          pastedEventRecords
        }: {
          eventRecords: ProjectTimeRecord[];
          pastedEventRecords: ProjectTimeRecord[];
        }) => {
          restoreProjectTimes(eventRecords, pastedEventRecords, this.copiedProjectTimes);
        }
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
          const resourceIds = resource
            ? getProjectAssignmentResourceIds(resource.id, this.resources)
            : [];
          const timeRange = this.draggedProjectTimeRange;

          this.draggedProjectTimeRange = null;

          if (!context.valid || !project || !resourceIds.length || !timeRange) {
            return;
          }

          for (const resourceId of resourceIds) {
            this.scheduler?.eventStore.add({
              name: project.name,
              startDate: timeRange.startDate,
              endDate: timeRange.endDate,
              resourceId
            });
          }
        }
      }
    });
  }

  get availablePeople(): Person[] {
    const crewMemberIds = this.activeCrewId === null
      ? undefined
      : this.crewMemberships.get(this.activeCrewId);
    return filterPeopleToAdd(
      this.people,
      this.crewSearchQuery,
      personId => Boolean(crewMemberIds?.has(personId))
    );
  }

  openCrewPeoplePicker(crewId: number | string, crewName: string, button: HTMLElement): void {
    const bounds = button.getBoundingClientRect();
    this.activeCrewId = crewId;
    this.activeCrewName = crewName;
    this.crewSearchQuery = '';
    this.crewPickerPosition = {
      left: Math.min(bounds.right + 8, window.innerWidth - 300),
      top: Math.min(bounds.top, window.innerHeight - 320)
    };
  }

  updateCrewSearchQuery(event: Event): void {
    this.crewSearchQuery = (event.target as HTMLInputElement).value;
  }

  addPersonToCrew(person: Person): void {
    if (this.activeCrewId === null || !this.scheduler) {
      return;
    }

    const crew = this.scheduler.resourceStore.getById(this.activeCrewId);
    const crewData = this.resources.find(resource => resource.id === this.activeCrewId);
    const crewMemberIds = this.crewMemberships.get(this.activeCrewId);
    if (!crew || !crewData || !crewMemberIds || crewMemberIds.has(person.id)) {
      return;
    }

    const membership = {
      id: `crew-membership-${this.nextCrewMembershipId++}`,
      name: person.name
    };
    crew.appendChild(membership);
    (crewData.children ??= []).push(membership);
    crewMemberIds.add(person.id);
    void this.scheduler.expand(crew);
    this.closeCrewPeoplePicker();
  }

  closeCrewPeoplePicker(): void {
    this.activeCrewId = null;
    this.activeCrewName = '';
    this.crewSearchQuery = '';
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
