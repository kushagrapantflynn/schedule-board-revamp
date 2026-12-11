import {
  crews,
  employees,
  effectiveTimes,
  ProjectAssignment,
  ScheduleBoardApi,
} from './schedule-board-api';

class MemoryStorage implements Storage {
  private readonly values = new Map<string, string>();
  failWrites = false;

  get length(): number {
    return this.values.size;
  }

  clear(): void {
    this.values.clear();
  }

  getItem(key: string): string | null {
    return this.values.get(key) ?? null;
  }

  key(index: number): string | null {
    return Array.from(this.values.keys())[index] ?? null;
  }

  removeItem(key: string): void {
    this.values.delete(key);
  }

  setItem(key: string, value: string): void {
    if (this.failWrites) {
      throw new Error('write blocked');
    }
    this.values.set(key, value);
  }
}

describe('ScheduleBoardApi', () => {
  const branch = 'branch-01';
  const start = '2026-03-02T08:00:00.000Z';
  const end = '2026-03-02T16:00:00.000Z';
  let storage: MemoryStorage;
  let api: ScheduleBoardApi;

  const create = (
    overrides: Partial<{
      branchCode: string;
      projectId: number;
      crewId: string;
      workerIds: number[];
      startTime: string;
      endTime: string;
      note: string;
    }> = {},
  ): ProjectAssignment =>
    api.create(overrides.branchCode ?? branch, {
      projectId: overrides.projectId ?? 101,
      crewId: overrides.crewId ?? 'crew-bob',
      workerIds: overrides.workerIds ?? [1, 3],
      startTime: overrides.startTime ?? start,
      endTime: overrides.endTime ?? end,
      ...(overrides.note === undefined ? {} : { note: overrides.note }),
    });

  beforeEach(() => {
    storage = new MemoryStorage();
    api = new ScheduleBoardApi(storage);
  });

  it('exports reference data including John as Bob crew member and foreman', () => {
    const john = employees.find((employee) => employee.name === 'John');
    const bobsCrew = crews.find((crew) => crew.id === 'crew-bob');
    const johnsCrew = crews.find((crew) => crew.id === 'crew-john');

    expect(john).toBeDefined();
    expect(bobsCrew?.workerIds).toContain(john?.id);
    expect(johnsCrew?.foremanId).toBe(john?.id);
  });

  it('lists only active assignments with half-open interval overlap', () => {
    const assignment = create();

    expect(api.list(branch, end, '2026-03-02T18:00:00.000Z')).toEqual([]);
    expect(
      api.list(branch, '2026-03-02T15:59:00.000Z', '2026-03-02T16:01:00.000Z')
        .map((item) => item.id),
    ).toEqual([assignment.id]);
  });

  it('returns detached clones from create, get, and list', () => {
    const assignment = create();
    assignment.schedules[0].note = 'local mutation';
    const fetched = api.get(branch, assignment.id)!;
    fetched.schedules.pop();

    expect(api.get(branch, assignment.id)?.schedules).toHaveSize(2);
    expect(api.list(branch, start, end)[0].schedules[0].note).toBe('');
  });

  it('moves inherited and explicit times while optionally changing crew', () => {
    const assignment = create();
    api.updateWorker(branch, assignment.id, assignment.schedules[0].id, {
      startTime: '2026-03-02T09:00:00.000Z',
      endTime: null,
    });

    const moved = api.move(
      branch,
      assignment.id,
      '2026-03-02T10:00:00.000Z',
      '2026-03-02T18:00:00.000Z',
      'crew-john',
    );

    expect(moved.crewId).toBe('crew-john');
    expect(moved.schedules[0].startTime).toBe('2026-03-02T11:00:00.000Z');
    expect(moved.schedules[0].endTime).toBeNull();
    expect(moved.schedules[1].startTime).toBeNull();
    expect(effectiveTimes(moved, moved.schedules[0])).toEqual({
      startTime: '2026-03-02T11:00:00.000Z',
      endTime: '2026-03-02T18:00:00.000Z',
    });
  });

  it('creates supplied worker overrides and notes in one operation', () => {
    const assignment = api.create(branch, {
      projectId: 101,
      crewId: 'crew-bob',
      workerIds: [1, 3],
      startTime: start,
      endTime: end,
      schedules: [
        {
          id: 'custom-worker-1',
          employeeId: 1,
          startTime: '2026-03-02T09:00:00.000Z',
          endTime: null,
          note: 'early start',
        },
        {
          id: 'custom-worker-2',
          employeeId: 3,
          startTime: null,
          endTime: '2026-03-02T15:00:00.000Z',
          note: 'leave early',
        },
      ],
    });

    expect(assignment.schedules[0].id).toBe('custom-worker-1');
    expect(assignment.schedules[0].note).toBe('early start');
    expect(effectiveTimes(assignment, assignment.schedules[0])).toEqual({
      startTime: '2026-03-02T09:00:00.000Z',
      endTime: end,
    });
    expect(effectiveTimes(assignment, assignment.schedules[1])).toEqual({
      startTime: start,
      endTime: '2026-03-02T15:00:00.000Z',
    });
  });

  it('preserves explicit overrides on resize and rejects out-of-parent bounds atomically', () => {
    const assignment = create();
    api.updateWorker(branch, assignment.id, assignment.schedules[0].id, {
      startTime: '2026-03-02T09:00:00.000Z',
      endTime: '2026-03-02T15:00:00.000Z',
    });
    const resized = api.update(branch, assignment.id, {
      endTime: '2026-03-02T15:30:00.000Z',
    });
    expect(resized.schedules[0].startTime).toBe('2026-03-02T09:00:00.000Z');
    expect(resized.schedules[0].endTime).toBe('2026-03-02T15:00:00.000Z');

    const before = storage.getItem(storage.key(0)!);
    expect(() =>
      api.update(branch, assignment.id, {
        endTime: '2026-03-02T14:00:00.000Z',
      }),
    ).toThrowError(/within the assignment/);
    expect(storage.getItem(storage.key(0)!)).toBe(before);
  });

  it('supports replacement schedules and rejects duplicate employees without persisting', () => {
    const assignment = create();
    const replacement = {
      ...assignment.schedules[0],
      id: 'replacement-worker-id',
      employeeId: 4,
      startTime: null,
      endTime: null,
    };
    const updated = api.update(branch, assignment.id, {
      schedules: [replacement],
    });
    expect(updated.schedules).toEqual([replacement]);

    const before = storage.getItem(storage.key(0)!);
    expect(() =>
      api.update(branch, assignment.id, {
        schedules: [replacement, { ...replacement, id: 'another-id' }],
      }),
    ).toThrowError(/Duplicate worker/);
    expect(storage.getItem(storage.key(0)!)).toBe(before);
  });

  it('validates resources, dates, and duplicate workers before persistence', () => {
    const before = storage.getItem(storage.key(0) ?? '');
    expect(() => create({ workerIds: [1, 1] })).toThrowError(/Duplicate worker/);
    expect(() => create({ projectId: 999 })).toThrowError(/Unknown project/);
    expect(() => create({ startTime: '2026-02-31T08:00:00.000Z' }))
      .toThrowError(/Invalid date\/time/);
    expect(storage.getItem(storage.key(0) ?? '')).toBe(before);
  });

  it('copies assignments with dates and nullable overrides but fresh IDs', () => {
    const source = create();
    api.updateWorker(branch, source.id, source.schedules[0].id, {
      startTime: '2026-03-02T09:00:00.000Z',
    });

    const copy = api.copyAssignment(branch, source.id, 'crew-john');
    expect(copy.startTime).toBe(source.startTime);
    expect(copy.endTime).toBe(source.endTime);
    expect(copy.schedules[0].startTime).toBe('2026-03-02T09:00:00.000Z');
    expect(copy.schedules[0].endTime).toBeNull();
    expect(copy.schedules[1].startTime).toBeNull();
    expect(copy.id).not.toBe(source.id);
    expect(copy.schedules.map((worker) => worker.id)).not.toEqual(
      source.schedules.map((worker) => worker.id),
    );
  });

  it('copies a worker using effective dates and enforces same-project destination', () => {
    const source = create();
    const destination = create({
      workerIds: [4],
      startTime: '2026-03-02T08:00:00.000Z',
      endTime: '2026-03-02T16:00:00.000Z',
    });
    const copied = api.copyWorker(
      branch,
      source.id,
      source.schedules[0].id,
      destination.id,
      2,
    );

    expect(copied.schedules[1].employeeId).toBe(2);
    expect(copied.schedules[1].startTime).toBe(source.startTime);
    expect(copied.schedules[1].endTime).toBe(source.endTime);
    expect(copied.schedules[1].id).not.toBe(source.schedules[0].id);

    const otherProject = create({ projectId: 102 });
    const before = storage.getItem(storage.key(0)!);
    expect(() =>
      api.copyWorker(
        branch,
        source.id,
        source.schedules[0].id,
        otherProject.id,
        2,
      ),
    ).toThrowError(/same project/);
    expect(storage.getItem(storage.key(0)!)).toBe(before);
  });

  it('soft-deletes assignments and removes only the requested worker', () => {
    const assignment = create();
    const removed = api.deleteWorker(
      branch,
      assignment.id,
      assignment.schedules[0].id,
    );
    expect(removed.deletedIds).toEqual([assignment.schedules[0].id]);
    expect(removed.assignment.schedules.map((worker) => worker.employeeId)).toEqual([3]);

    const deleted = api.delete(branch, assignment.id);
    expect(deleted.deletedIds).toEqual([
      assignment.id,
      assignment.schedules[1].id,
    ]);
    expect(api.list(branch, start, end)).toEqual([]);
    expect(api.get(branch, assignment.id)?.isDeleted).toBeTrue();
  });

  it('isolates branch data and persists across service instances', () => {
    const assignment = create();
    const other = create({ branchCode: 'branch-02' });
    const reloaded = new ScheduleBoardApi(storage);

    expect(reloaded.get(branch, assignment.id)?.id).toBe(assignment.id);
    expect(reloaded.get(branch, other.id)).toBeUndefined();
    expect(reloaded.get('branch-02', other.id)?.id).toBe(other.id);
  });

  it('does not partially mutate persisted data when storage writes fail', () => {
    const assignment = create();
    const before = storage.getItem(storage.key(0)!);
    storage.failWrites = true;

    expect(() =>
      api.move(
        branch,
        assignment.id,
        '2026-03-02T09:00:00.000Z',
        '2026-03-02T17:00:00.000Z',
      ),
    ).toThrowError(/Unable to persist/);
    storage.failWrites = false;
    expect(api.get(branch, assignment.id)?.startTime).toBe(start);
    expect(storage.getItem(storage.key(0)!)).toBe(before);
  });

  it('reports corrupt persisted data instead of treating it as empty', () => {
    storage.setItem('schedule-board-api:v2', '{broken');

    expect(() => api.list(branch, start, end)).toThrowError(/Corrupt schedule board storage/);
    expect(() => api.create(branch, {
      projectId: 101,
      crewId: 'crew-bob',
      workerIds: [],
      startTime: start,
      endTime: end,
    })).toThrowError(/Corrupt schedule board storage/);
  });

  it('explicitly clears only POC data even when storage is corrupt', () => {
    storage.setItem('schedule-board-api:v2', '{broken');
    storage.setItem('unrelated-data', 'keep');
    expect(() => api.list(branch, start, end)).toThrow();

    api.clearAllPocData();

    expect(storage.getItem('schedule-board-api:v2')).toBeNull();
    expect(storage.getItem('unrelated-data')).toBe('keep');
    expect(api.list(branch, start, end)).toEqual([]);
  });

  it('normalizes offset input dates and worker overrides to UTC', () => {
    const assignment = api.create(branch, {
      projectId: 101,
      crewId: 'crew-bob',
      workerIds: [1],
      startTime: '2026-03-02T03:00:00-05:00',
      endTime: '2026-03-02T11:00:00-05:00',
      schedules: [{
        id: 'utc-worker',
        employeeId: 1,
        startTime: '2026-03-02T04:00:00-05:00',
        endTime: null,
        note: '',
      }],
    });
    expect(assignment.startTime).toBe(start);
    expect(assignment.endTime).toBe(end);
    expect(assignment.deletedAt).toBeNull();
    expect(assignment.schedules[0].startTime).toBe('2026-03-02T09:00:00.000Z');

    const updated = api.updateWorker(branch, assignment.id, 'utc-worker', {
      endTime: '2026-03-02T10:00:00-05:00',
    });
    expect(updated.schedules[0].endTime).toBe('2026-03-02T15:00:00.000Z');
    expect(api.get(branch, assignment.id)?.schedules[0].endTime)
      .toBe('2026-03-02T15:00:00.000Z');
    const resized = api.update(branch, assignment.id, {
      endTime: '2026-03-02T12:00:00-05:00',
    });
    expect(resized.endTime).toBe('2026-03-02T17:00:00.000Z');
    const moved = api.move(
      branch,
      assignment.id,
      '2026-03-03T03:00:00-05:00',
      '2026-03-03T12:00:00-05:00',
    );
    expect(moved.startTime).toBe('2026-03-03T08:00:00.000Z');
    expect(moved.schedules[0].startTime).toBe('2026-03-03T09:00:00.000Z');
    expect(() => api.update(branch, assignment.id, {
      startTime: '2026-03-02T24:00:00Z',
    })).toThrowError(/Invalid date\/time/);
  });

  it('rejects invalid stored metadata timestamps', () => {
    const assignment = create();
    const key = 'schedule-board-api:v2';
    const original = storage.getItem(key)!;
    for (const field of ['createdTime', 'lastModified']) {
      const state = JSON.parse(original);
      state.branches[branch][0].timeInfo[field] = 'not-a-date';
      storage.setItem(key, JSON.stringify(state));
      expect(() => api.get(branch, assignment.id)).toThrowError(/Invalid date\/time/);
    }
    const state = JSON.parse(original);
    state.branches[branch][0].isDeleted = true;
    state.branches[branch][0].deletedAt = '2026-02-31T12:00:00.000Z';
    storage.setItem(key, JSON.stringify(state));
    expect(() => api.get(branch, assignment.id)).toThrowError(/Invalid date\/time/);
  });

  it('resets one branch to a valid sample assignment', () => {
    create();
    create({ branchCode: 'branch-02' });
    api.reset(branch);

    const samples = api.list(branch, '2020-01-01T00:00:00.000Z', '2040-01-01T00:00:00.000Z');
    expect(samples).toHaveSize(1);
    expect(samples[0].schedules).toHaveSize(2);
    expect(
      api.list(
        'branch-02',
        '2020-01-01T00:00:00.000Z',
        '2040-01-01T00:00:00.000Z',
      ),
    ).toHaveSize(1);
  });
});
