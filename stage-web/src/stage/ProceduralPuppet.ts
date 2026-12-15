import type { AvatarFrame, AvatarRenderer } from './AvatarCanvas';

export class ProceduralPuppet implements AvatarRenderer {
  private readonly context: CanvasRenderingContext2D;
  private readonly size: number;

  constructor(private readonly canvas: HTMLCanvasElement) {
    const context = canvas.getContext('2d');
    if (!context) throw new Error('无法创建程序化 2D 形象画布。');
    this.context = context;
    this.size = canvas.width;
  }

  draw(frame: AvatarFrame) {
    const c = this.context;
    const s = this.size;
    c.clearRect(0, 0, s, s);
    c.save();
    c.translate(s / 2 + frame.yaw * 110, s * 0.51 + frame.pitch * 35);
    c.rotate(frame.tilt);
    c.globalAlpha = 0.95;
    c.fillStyle = 'rgba(112,87,180,.2)'; c.beginPath(); c.arc(0, 20, 450, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#3b2a64'; c.beginPath(); c.ellipse(0, 520, 280, 360, 0, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#ffd0ae'; c.beginPath(); c.ellipse(0, -20, 214, 260, 0, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#a44e9a'; c.beginPath(); c.ellipse(0, -178, 224, 138, 0, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#3b2453';
    c.beginPath();
    c.moveTo(-208, -180);
    c.quadraticCurveTo(-260, 52, -170, 94);
    c.quadraticCurveTo(-92, -45, -80, -178);
    c.fill();
    c.beginPath(); c.moveTo(208, -180); c.quadraticCurveTo(260, 52, 170, 94); c.quadraticCurveTo(92, -45, 80, -178); c.fill();
    const eyeOpen = Math.max(0.08, 1 - frame.blink);
    this.eye(c, -82, -30, eyeOpen); this.eye(c, 82, -30, eyeOpen);
    c.strokeStyle = '#7a3b6d'; c.lineWidth = 9; c.lineCap = 'round';
    c.beginPath(); c.arc(0, 81, Math.max(10, frame.mouth * 40), 0.18, Math.PI - 0.18); c.stroke();
    c.globalAlpha = 1;
    if (frame.motion === 'wave' || frame.motion === 'cheer') this.arm(c, 260, 235, -1.15);
    if (frame.motion === 'point_card') this.arm(c, 260, 250, -0.36);
    c.restore();
  }

  dispose() { this.context.clearRect(0, 0, this.canvas.width, this.canvas.height); }

  private eye(c: CanvasRenderingContext2D, x: number, y: number, openness: number) {
    c.save(); c.translate(x, y); c.scale(1, openness);
    c.fillStyle = '#fff'; c.beginPath(); c.ellipse(0, 0, 42, 32, 0, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#442c78'; c.beginPath(); c.arc(0, 2, 16, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#fff'; c.beginPath(); c.arc(-4, -4, 5, 0, Math.PI * 2); c.fill(); c.restore();
  }

  private arm(c: CanvasRenderingContext2D, x: number, y: number, angle: number) {
    c.save(); c.translate(x, y); c.rotate(angle); c.fillStyle = '#4b3477';
    c.beginPath(); c.roundRect(-32, 0, 64, 260, 28); c.fill(); c.fillStyle = '#ffd0ae';
    c.beginPath(); c.arc(0, -22, 37, 0, Math.PI * 2); c.fill(); c.restore();
  }
}
