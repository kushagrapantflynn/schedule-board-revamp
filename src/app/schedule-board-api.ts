export interface Employee {
  id: number;
  name: string;
}

export interface Crew {
  id: string;
  name: string;
  foremanId: number;
  workerIds: number[];
}

export interface Project {
  id: number;
  name: string;
}

export interface WorkerSchedule {
  id: string;
  employeeId: number;
  startTime: string | null;
  endTime: string | null;
  note: string;
}

export interface ProjectAssignment {
  id: string;
  branchCode: string;
  projectId: number;
  crewId: string;
  startTime: string;
  endTime: string;
  note: string;
  timeInfo: {
    createdTime: string;
    lastModified: string;
  };
  isDeleted: boolean;
  deletedAt: string | null;
  schedules: WorkerSchedule[];
}

export interface AssignmentInput {
  projectId: number;
  crewId: string;
  workerIds: number[];
  startTime: string;
  endTime: string;
  note?: string;
  schedules?: WorkerSchedule[];
}

export type AssignmentPatch = Partial<
  Pick<
    ProjectAssignment,
    'projectId' | 'crewId' | 'startTime' | 'endTime' | 'note' | 'schedules'
  >
>;

export type WorkerPatch = Partial<
  Pick<WorkerSchedule, 'employeeId' | 'startTime' | 'endTime' | 'note'>
>;

export const employees: Employee[] = [
  { id: 1, name: 'John' },
  { id: 2, name: 'Bob' },
  { id: 3, name: 'Alice' },
  { id: 4, name: 'Casey' },
];

export const crews: Crew[] = [
  { id: 'crew-bob', name: "Bob's Crew", foremanId: 2, workerIds: [1, 3] },
  { id: 'crew-john', name: "John's Crew", foremanId: 1, workerIds: [4] },
];

export const projects: Project[] = [
  { id: 101, name: 'North Wing' },
  { id: 102, name: 'South Wing' },
];

export const STORAGE_KEY = 'schedule-board-api:v2';
const own = (value: object, key: PropertyKey): boolean =>
  Object.prototype.hasOwnProperty.call(value, key);

type BranchState = Record<string, ProjectAssignment[]>;

interface StoredState {
  version: 2;
  branches: BranchState;
}

export function effectiveTimes(
  assignment: ProjectAssignment,
  worker: WorkerSchedule,
): { startTime: string; endTime: string } {
  return {
    startTime: worker.startTime ?? assignment.startTime,
    endTime: worker.endTime ?? assignment.endTime,
  };
}

export class ScheduleBoardApi {
  constructor(private readonly storage: Storage = globalThis.localStorage) {}

  readRawStorage(): string | null {
    try {
      return this.storage.getItem(STORAGE_KEY);
    } catch (error) {
      throw new Error(`Unable to read schedule board storage: ${this.message(error)}`);
    }
  }

  list(
    branchCode: string,
    startTime: string,
    endTime: string,
  ): ProjectAssignment[] {
    this.validateBranch(branchCode);
    this.validateRange(startTime, endTime);
    return this.readBranch(branchCode)
      .filter(
        (assignment) =>
          !assignment.isDeleted &&
          this.time(startTime) < this.time(assignment.endTime) &&
          this.time(assignment.startTime) < this.time(endTime),
      )
      .map((assignment) => this.clone(assignment));
  }

  get(branchCode: string, id: string): ProjectAssignment | undefined {
    this.validateBranch(branchCode);
    const assignment = this.readBranch(branchCode).find(
      (item) => item.id === id,
    );
    return assignment ? this.clone(assignment) : undefined;
  }

  create(branchCode: string, input: AssignmentInput): ProjectAssignment {
    this.validateBranch(branchCode);
    if (!Array.isArray(input.workerIds)) {
      throw new Error('Worker IDs must be an array');
    }
    if (
      input.schedules !== undefined &&
      (!Array.isArray(input.schedules) ||
        input.workerIds.length !== input.schedules.length ||
        input.workerIds.some(
          (employeeId, index) =>
            employeeId !== input.schedules?.[index]?.employeeId,
        ))
    ) {
      throw new Error('Worker IDs must match the supplied schedules');
    }
    if (input.note !== undefined && typeof input.note !== 'string') {
      throw new Error('Assignment note must be a string');
    }
    const state = this.readState();
    const assignment: ProjectAssignment = this.normalizeAssignmentTimes({
      id: this.newId(),
      branchCode,
      projectId: input.projectId,
      crewId: input.crewId,
      startTime: input.startTime,
      endTime: input.endTime,
      note: input.note ?? '',
      timeInfo: { createdTime: this.now(), lastModified: this.now() },
      isDeleted: false,
      deletedAt: null,
      schedules:
        input.schedules === undefined
          ? input.workerIds.map((employeeId) => ({
              id: this.newId(),
              employeeId,
              startTime: null,
              endTime: null,
              note: '',
            }))
          : input.schedules.map((schedule) => ({ ...schedule })),
    });
    const branch = this.getOrCreateBranch(state, branchCode);
    this.assertNewAssignment(branch, assignment);
    this.validateAssignment(assignment);
    branch.push(assignment);
    this.writeState(state);
    return this.clone(assignment);
  }

  update(
    branchCode: string,
    id: string,
    patch: AssignmentPatch,
  ): ProjectAssignment {
    this.validateBranch(branchCode);
    const state = this.readState();
    const assignment = this.requireActiveAssignment(state, branchCode, id);
    if (own(patch, 'schedules') && !Array.isArray(patch.schedules)) {
      throw new Error('Schedules must be an array');
    }
    const updated: ProjectAssignment = this.normalizeAssignmentTimes({
      ...assignment,
      ...(own(patch, 'projectId') ? { projectId: patch.projectId } : {}),
      ...(own(patch, 'crewId') ? { crewId: patch.crewId } : {}),
      ...(own(patch, 'startTime') ? { startTime: patch.startTime } : {}),
      ...(own(patch, 'endTime') ? { endTime: patch.endTime } : {}),
      ...(own(patch, 'note') ? { note: patch.note } : {}),
      timeInfo: { ...assignment.timeInfo, lastModified: this.now() },
      schedules: own(patch, 'schedules')
        ? patch.schedules!.map((schedule) => ({ ...schedule }))
        : assignment.schedules,
    });
    this.validateAssignment(updated);
    Object.assign(assignment, updated);
    this.writeState(state);
    return this.clone(assignment);
  }

  move(
    branchCode: string,
    id: string,
    startTime: string,
    endTime: string,
    crewId?: string,
  ): ProjectAssignment {
    this.validateBranch(branchCode);
    const state = this.readState();
    const assignment = this.requireActiveAssignment(state, branchCode, id);
    this.validateRange(startTime, endTime);
    const delta = this.time(startTime) - this.time(assignment.startTime);
    const moved: ProjectAssignment = this.normalizeAssignmentTimes({
      ...assignment,
      startTime,
      endTime,
      crewId: crewId ?? assignment.crewId,
      timeInfo: { ...assignment.timeInfo, lastModified: this.now() },
      schedules: assignment.schedules.map((worker) => ({
        ...worker,
        startTime:
          worker.startTime === null
            ? null
            : this.shift(worker.startTime, delta),
        endTime:
          worker.endTime === null ? null : this.shift(worker.endTime, delta),
      })),
    });
    this.validateAssignment(moved);
    Object.assign(assignment, moved);
    this.writeState(state);
    return this.clone(assignment);
  }

  updateWorker(
    branchCode: string,
    assignmentId: string,
    workerId: string,
    patch: WorkerPatch,
  ): ProjectAssignment {
    this.validateBranch(branchCode);
    const state = this.readState();
    const assignment = this.requireActiveAssignment(
      state,
      branchCode,
      assignmentId,
    );
    const worker = assignment.schedules.find(
      (schedule) => schedule.id === workerId,
    );
    if (!worker) {
      throw new Error(`Worker ${workerId} is not assigned to ${assignmentId}`);
    }
    const updatedWorker: WorkerSchedule = {
      ...worker,
      ...(own(patch, 'employeeId') ? { employeeId: patch.employeeId! } : {}),
      ...(own(patch, 'startTime') ? { startTime: patch.startTime! } : {}),
      ...(own(patch, 'endTime') ? { endTime: patch.endTime! } : {}),
      ...(own(patch, 'note') ? { note: patch.note! } : {}),
    };
    const schedules = assignment.schedules.map((schedule) =>
      schedule.id === worker.id ? updatedWorker : schedule,
    );
    const updated = this.normalizeAssignmentTimes({
      ...assignment,
      schedules,
      timeInfo: { ...assignment.timeInfo, lastModified: this.now() },
    });
    this.validateAssignment(updated);
    Object.assign(assignment, updated);
    this.writeState(state);
    return this.clone(assignment);
  }

  delete(branchCode: string, id: string): { deletedIds: string[] } {
    this.validateBranch(branchCode);
    const state = this.readState();
    const assignment = this.requireActiveAssignment(state, branchCode, id);
    assignment.isDeleted = true;
    assignment.deletedAt = this.now();
    assignment.timeInfo.lastModified = assignment.deletedAt;
    this.writeState(state);
    return {
      deletedIds: [assignment.id, ...assignment.schedules.map((worker) => worker.id)],
    };
  }

  deleteWorker(
    branchCode: string,
    id: string,
    workerId: string,
  ): { assignment: ProjectAssignment; deletedIds: string[] } {
    this.validateBranch(branchCode);
    const state = this.readState();
    const assignment = this.requireActiveAssignment(state, branchCode, id);
    const worker = assignment.schedules.find(
      (schedule) => schedule.id === workerId,
    );
    if (!worker) {
      throw new Error(`Worker ${workerId} is not assigned to ${id}`);
    }
    assignment.schedules = assignment.schedules.filter(
      (schedule) => schedule.id !== worker.id,
    );
    assignment.timeInfo.lastModified = this.now();
    this.writeState(state);
    return {
      assignment: this.clone(assignment),
      deletedIds: [worker.id],
    };
  }

  copyAssignment(
    branchCode: string,
    id: string,
    destinationCrewId: string,
  ): ProjectAssignment {
    this.validateBranch(branchCode);
    const state = this.readState();
    const source = this.requireActiveAssignment(state, branchCode, id);
    this.requireCrew(destinationCrewId);
    const timestamp = this.now();
    const copy: ProjectAssignment = this.normalizeAssignmentTimes({
      ...source,
      id: this.newId(),
      crewId: destinationCrewId,
      timeInfo: { createdTime: timestamp, lastModified: timestamp },
      isDeleted: false,
      deletedAt: null,
      schedules: source.schedules.map((worker) => ({
        ...worker,
        id: this.newId(),
      })),
    });
    const branch = this.getOrCreateBranch(state, branchCode);
    this.assertNewAssignment(branch, copy);
    this.validateAssignment(copy);
    branch.push(copy);
    this.writeState(state);
    return this.clone(copy);
  }

  copyWorker(
    branchCode: string,
    sourceAssignmentId: string,
    workerId: string,
    destinationAssignmentId: string,
    employeeId: number,
  ): ProjectAssignment {
    this.validateBranch(branchCode);
    const state = this.readState();
    const source = this.requireActiveAssignment(
      state,
      branchCode,
      sourceAssignmentId,
    );
    const destination = this.requireActiveAssignment(
      state,
      branchCode,
      destinationAssignmentId,
    );
    if (source.projectId !== destination.projectId) {
      throw new Error('Workers can only be copied between assignments in the same project');
    }
    const sourceWorker = source.schedules.find(
      (worker) => worker.id === workerId,
    );
    if (!sourceWorker) {
      throw new Error(`Worker ${workerId} is not assigned to ${sourceAssignmentId}`);
    }
    this.requireEmployee(employeeId);
    if (
      destination.schedules.some(
        (worker) => worker.employeeId === employeeId,
      )
    ) {
      throw new Error(`Employee ${employeeId} is already assigned`);
    }
    const times = effectiveTimes(source, sourceWorker);
    const copiedWorker: WorkerSchedule = {
      id: this.newId(),
      employeeId,
      startTime: times.startTime,
      endTime: times.endTime,
      note: sourceWorker.note,
    };
    const updated = this.normalizeAssignmentTimes({
      ...destination,
      schedules: [...destination.schedules, copiedWorker],
      timeInfo: { ...destination.timeInfo, lastModified: this.now() },
    });
    this.validateAssignment(updated);
    Object.assign(destination, updated);
    this.writeState(state);
    return this.clone(destination);
  }

  reset(branchCode: string): void {
    this.validateBranch(branchCode);
    const state = this.readState();
    const now = this.now();
    const monday = new Date();
    monday.setHours(8, 0, 0, 0);
    monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
    const end = new Date(monday);
    end.setDate(end.getDate() + 1);
    end.setHours(17, 0, 0, 0);
    const assignment: ProjectAssignment = {
      id: this.newId(),
      branchCode,
      projectId: 101,
      crewId: 'crew-bob',
      startTime: monday.toISOString(),
      endTime: end.toISOString(),
      note: '',
      timeInfo: { createdTime: now, lastModified: now },
      isDeleted: false,
      deletedAt: null,
      schedules: [1, 3].map((employeeId) => ({
        id: this.newId(),
        employeeId,
        startTime: null,
        endTime: null,
        note: '',
      })),
    };
    this.validateAssignment(assignment);
    state.branches[branchCode] = [assignment];
    this.writeState(state);
  }

  clearAllPocData(): void {
    try {
      this.storage.removeItem(STORAGE_KEY);
    } catch (error) {
      throw new Error(`Unable to clear schedule board storage: ${this.message(error)}`);
    }
  }

  private readBranch(branchCode: string): ProjectAssignment[] {
    return this.readState().branches[branchCode] ?? [];
  }

  private readState(): StoredState {
    const raw = this.readRawStorage();
    if (raw === null) {
      return { version: 2, branches: Object.create(null) as BranchState };
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch (error) {
      throw new Error(`Corrupt schedule board storage: ${this.message(error)}`);
    }
    if (
      !this.isObject(parsed) ||
      parsed['version'] !== 2 ||
      !this.isObject(parsed['branches'])
    ) {
      throw new Error('Corrupt schedule board storage: invalid v2 document');
    }

    const branches = Object.create(null) as BranchState;
    const allIds = new Set<string>();
    for (const [branchCode, value] of Object.entries(parsed['branches'])) {
      if (!branchCode || !Array.isArray(value)) {
        throw new Error('Corrupt schedule board storage: invalid branch records');
      }
      const assignments = value as unknown[];
      for (const assignment of assignments) {
        if (
          !this.isObject(assignment) ||
          assignment['branchCode'] !== branchCode ||
          typeof assignment['id'] !== 'string' ||
          allIds.has(assignment['id'])
        ) {
          throw new Error('Corrupt schedule board storage: invalid assignment');
        }
        allIds.add(assignment['id'] as string);
        this.validateAssignment(assignment as unknown as ProjectAssignment);
        for (const schedule of (assignment as unknown as ProjectAssignment).schedules) {
          if (allIds.has(schedule.id)) {
            throw new Error('Corrupt schedule board storage: duplicate worker id');
          }
          allIds.add(schedule.id);
        }
      }
      branches[branchCode] = assignments as ProjectAssignment[];
    }
    return { version: 2, branches };
  }

  private writeState(state: StoredState): void {
    this.validateState(state);
    try {
      this.storage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (error) {
      throw new Error(`Unable to persist schedule board storage: ${this.message(error)}`);
    }
  }

  private getOrCreateBranch(
    state: StoredState,
    branchCode: string,
  ): ProjectAssignment[] {
    if (!own(state.branches, branchCode)) {
      state.branches[branchCode] = [];
    }
    return state.branches[branchCode];
  }

  private requireActiveAssignment(
    state: StoredState,
    branchCode: string,
    id: string,
  ): ProjectAssignment {
    const assignment = (state.branches[branchCode] ?? []).find(
      (item) => item.id === id,
    );
    if (!assignment || assignment.isDeleted) {
      throw new Error(`Assignment ${id} was not found in branch ${branchCode}`);
    }
    return assignment;
  }

  private assertNewAssignment(
    branch: ProjectAssignment[],
    assignment: ProjectAssignment,
  ): void {
    const ids = new Set<string>();
    for (const existing of branch) {
      ids.add(existing.id);
      existing.schedules.forEach((schedule) => ids.add(schedule.id));
    }
    for (const id of [
      assignment.id,
      ...assignment.schedules.map((schedule) => schedule.id),
    ]) {
      if (ids.has(id)) {
        throw new Error(`Duplicate schedule id ${id}`);
      }
      ids.add(id);
    }
  }

  private validateState(state: StoredState): void {
    const ids = new Set<string>();
    for (const [branchCode, assignments] of Object.entries(state.branches)) {
      for (const assignment of assignments) {
        if (assignment.branchCode !== branchCode) {
          throw new Error('Assignment branch does not match storage branch');
        }
        this.validateAssignment(assignment);
        for (const id of [
          assignment.id,
          ...assignment.schedules.map((schedule) => schedule.id),
        ]) {
          if (ids.has(id)) {
            throw new Error(`Duplicate schedule id ${id}`);
          }
          ids.add(id);
        }
      }
    }
  }

  private validateAssignment(assignment: ProjectAssignment): void {
    if (
      !this.isObject(assignment) ||
      typeof assignment.id !== 'string' ||
      !assignment.id ||
      typeof assignment.branchCode !== 'string' ||
      !assignment.branchCode ||
      typeof assignment.projectId !== 'number' ||
      typeof assignment.crewId !== 'string' ||
      typeof assignment.note !== 'string' ||
      typeof assignment.isDeleted !== 'boolean' ||
      !Array.isArray(assignment.schedules) ||
      !this.isObject(assignment.timeInfo) ||
      typeof assignment.timeInfo.createdTime !== 'string' ||
      typeof assignment.timeInfo.lastModified !== 'string' ||
      (assignment.deletedAt !== null &&
        typeof assignment.deletedAt !== 'string')
    ) {
      throw new Error('Invalid project assignment');
    }
    this.requireProject(assignment.projectId);
    this.requireCrew(assignment.crewId);
    this.validateRange(assignment.startTime, assignment.endTime);
    this.time(assignment.timeInfo.createdTime);
    this.time(assignment.timeInfo.lastModified);
    if (assignment.deletedAt !== null) {
      this.time(assignment.deletedAt);
    }
    if (assignment.isDeleted !== (assignment.deletedAt !== null)) {
      throw new Error('Invalid assignment deletion state');
    }
    const employeeIds = new Set<number>();
    const scheduleIds = new Set<string>();
    for (const schedule of assignment.schedules) {
      if (
        !this.isObject(schedule) ||
        typeof schedule.id !== 'string' ||
        !schedule.id ||
        typeof schedule.employeeId !== 'number' ||
        typeof schedule.note !== 'string' ||
        (schedule.startTime !== null &&
          typeof schedule.startTime !== 'string') ||
        (schedule.endTime !== null && typeof schedule.endTime !== 'string')
      ) {
        throw new Error('Invalid worker schedule');
      }
      this.requireEmployee(schedule.employeeId);
      if (employeeIds.has(schedule.employeeId) || scheduleIds.has(schedule.id)) {
        throw new Error('Duplicate worker in assignment');
      }
      employeeIds.add(schedule.employeeId);
      scheduleIds.add(schedule.id);
      const times = effectiveTimes(assignment, schedule);
      this.validateRange(times.startTime, times.endTime);
      if (
        this.time(times.startTime) < this.time(assignment.startTime) ||
        this.time(times.endTime) > this.time(assignment.endTime)
      ) {
        throw new Error('Worker times must be within the assignment');
      }
    }
  }

  private validateBranch(branchCode: string): void {
    if (typeof branchCode !== 'string' || !branchCode.trim()) {
      throw new Error('Branch code is required');
    }
  }

  private validateRange(startTime: string, endTime: string): void {
    const start = this.time(startTime);
    const end = this.time(endTime);
    if (start >= end) {
      throw new Error('Start time must be before end time');
    }
  }

  private time(value: string): number {
    if (typeof value !== 'string') {
      throw new Error('A valid date/time is required');
    }
    const match = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,3})?)?(?:Z|([+-])(\d{2}):(\d{2}))?)?$/.exec(value);
    if (!match) {
      throw new Error(`Invalid date/time: ${value}`);
    }
    const [, yearString, monthString, dayString, hour, minute, second, , offsetHour, offsetMinute] = match;
    const year = Number(yearString);
    const month = Number(monthString);
    const day = Number(dayString);
    const calendarDate = new Date(0);
    calendarDate.setUTCHours(0, 0, 0, 0);
    calendarDate.setUTCFullYear(year, month - 1, day);
    if (
      calendarDate.getUTCFullYear() !== year ||
      calendarDate.getUTCMonth() !== month - 1 ||
      calendarDate.getUTCDate() !== day ||
      (hour !== undefined && Number(hour) > 23) ||
      (minute !== undefined && Number(minute) > 59) ||
      (second !== undefined && Number(second) > 59) ||
      (offsetHour !== undefined && Number(offsetHour) > 23) ||
      (offsetMinute !== undefined && Number(offsetMinute) > 59)
    ) {
      throw new Error(`Invalid date/time: ${value}`);
    }
    const timestamp = Date.parse(value);
    if (!Number.isFinite(timestamp)) {
      throw new Error(`Invalid date/time: ${value}`);
    }
    return timestamp;
  }

  private normalizeAssignmentTimes(assignment: ProjectAssignment): ProjectAssignment {
    const normalize = (value: string): string => new Date(this.time(value)).toISOString();
    return {
      ...assignment,
      startTime: normalize(assignment.startTime),
      endTime: normalize(assignment.endTime),
      schedules: assignment.schedules.map((schedule) => ({
        ...schedule,
        startTime: schedule.startTime === null ? null : normalize(schedule.startTime),
        endTime: schedule.endTime === null ? null : normalize(schedule.endTime),
      })),
    };
  }

  private shift(value: string, delta: number): string {
    const timestamp = this.time(value) + delta;
    if (!Number.isFinite(timestamp)) {
      throw new Error(`Unable to shift date/time: ${value}`);
    }
    return new Date(timestamp).toISOString();
  }

  private requireEmployee(id: number): Employee {
    const employee = employees.find((item) => item.id === id);
    if (!employee) {
      throw new Error(`Unknown employee ${id}`);
    }
    return employee;
  }

  private requireCrew(id: string): Crew {
    const crew = crews.find((item) => item.id === id);
    if (!crew) {
      throw new Error(`Unknown crew ${id}`);
    }
    return crew;
  }

  private requireProject(id: number): Project {
    const project = projects.find((item) => item.id === id);
    if (!project) {
      throw new Error(`Unknown project ${id}`);
    }
    return project;
  }

  private newId(): string {
    if (!globalThis.crypto?.randomUUID) {
      throw new Error('crypto.randomUUID is required to create schedule IDs');
    }
    return globalThis.crypto.randomUUID();
  }

  private now(): string {
    return new Date().toISOString();
  }

  private clone<T>(value: T): T {
    return JSON.parse(JSON.stringify(value)) as T;
  }

  private isObject(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
  }

  private message(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
  }
}
