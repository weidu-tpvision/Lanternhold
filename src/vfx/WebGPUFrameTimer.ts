import { FrameTimeRecorder, type FrameTimeStats } from '../game/RenderBenchmark';

/** Times every GPU submission between the start and end of a render frame. */
export class WebGPUFrameTimer {
  private readonly queries: GPUQuerySet;
  private readonly resolveBuffer: GPUBuffer;
  private readonly readBuffer: GPUBuffer;
  private readonly samples = new FrameTimeRecorder(0, 1200);
  private active = false;
  private reading = false;
  private generation = 0;

  constructor(private readonly device: GPUDevice) {
    this.queries = device.createQuerySet({ type: 'timestamp', count: 2 });
    this.resolveBuffer = device.createBuffer({
      size: 16,
      usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC,
    });
    this.readBuffer = device.createBuffer({
      size: 16,
      usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
    });
  }

  public beginFrame(measuring: boolean): void {
    if (!measuring || this.reading) return;
    const encoder = this.device.createCommandEncoder();
    // Queue markers bracket Three.js's own submissions, including all six point-shadow faces.
    encoder
      .beginComputePass({
        timestampWrites: { querySet: this.queries, beginningOfPassWriteIndex: 0 },
      })
      .end();
    this.device.queue.submit([encoder.finish()]);
    this.active = true;
  }

  public endFrame(): void {
    if (!this.active) return;
    this.active = false;
    const encoder = this.device.createCommandEncoder();
    encoder
      .beginComputePass({
        timestampWrites: { querySet: this.queries, endOfPassWriteIndex: 1 },
      })
      .end();
    encoder.resolveQuerySet(this.queries, 0, 2, this.resolveBuffer, 0);
    encoder.copyBufferToBuffer(this.resolveBuffer, 0, this.readBuffer, 0, 16);
    this.device.queue.submit([encoder.finish()]);
    this.reading = true;
    void this.collect(this.generation);
  }

  public getStats(): FrameTimeStats | null {
    const stats = this.samples.getStats();
    return stats.sampleCount ? stats : null;
  }

  public reset(): void {
    this.generation++;
    this.samples.reset();
  }

  public dispose(): void {
    this.reset();
    this.queries.destroy();
    this.resolveBuffer.destroy();
    this.readBuffer.destroy();
  }

  private async collect(generation: number): Promise<void> {
    try {
      await this.readBuffer.mapAsync(GPUMapMode.READ);
      if (generation === this.generation) {
        const [start, end] = new BigUint64Array(this.readBuffer.getMappedRange());
        if (end > start) this.samples.record(Number(end - start) / 1e6);
      }
    } catch {
      // Device loss or disposal can cancel an in-flight readback.
    } finally {
      if (this.readBuffer.mapState === 'mapped') this.readBuffer.unmap();
      this.reading = false;
    }
  }
}
