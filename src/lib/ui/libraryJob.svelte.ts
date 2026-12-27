/** The Library's own job under way, kept here so that its progress and STOP outlive the page. */
class LibraryJob {
  doing = $state('');
  progress = $state(0);
  canceled = false;

  start(doing: string): void {
    this.doing = doing;
    this.progress = 0;
    this.canceled = false;
  }

  stop(): void {
    this.canceled = true;
  }

  end(): void {
    this.doing = '';
  }
}

export const libraryJob = new LibraryJob();
