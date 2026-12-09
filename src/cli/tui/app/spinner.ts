const SPINNER_FRAMES = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"] as const;

export class Spinner {
  private timer: ReturnType<typeof setInterval> | null = null;
  private index = 0;

  get frame(): string {
    return SPINNER_FRAMES[this.index]!;
  }

  start(onTick: (frame: string) => void): void {
    if (this.timer) return;
    this.timer = setInterval(() => {
      this.index = (this.index + 1) % SPINNER_FRAMES.length;
      onTick(this.frame);
    }, 90);
  }

  stop(): void {
    if (!this.timer) return;
    clearInterval(this.timer);
    this.timer = null;
  }
}
