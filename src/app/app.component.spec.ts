import { TestBed } from '@angular/core/testing';
import { AppComponent } from './app.component';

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

  it('should initialize the scheduler', () => {
    const fixture = TestBed.createComponent(AppComponent);
    fixture.detectChanges();
    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('.scheduler-header h1')?.textContent).toBe('Scheduler');
    expect(compiled.querySelector('.scheduler-host .b-scheduler')).not.toBeNull();
  });
});
