import * as THREE from 'three';
import type { CameraPose, ControlMode } from '../types/world';
import { CORE_ANCHOR } from '../spatial/memoryLayout';

export interface InputControllerCallbacks {
  onModeRequest: (nextMode: ControlMode) => void;
  onPointerLockChange: (locked: boolean) => void;
  onRecallTargetedNode: () => void;
  onFocusTargetedNode: () => void;
  onPrimaryActionClick: () => void;
}

const MAX_PITCH = THREE.MathUtils.degToRad(84);

export class DesktopInputController {
  private readonly camera: THREE.PerspectiveCamera;
  private readonly canvas: HTMLCanvasElement;
  private readonly callbacks: InputControllerCallbacks;

  private mode: ControlMode = 'explore';
  private pointerLocked = false;
  private isDraggingLook = false;
  private dragMovedDistance = 0;

  private yaw = 0;
  private pitch = -0.05;
  private readonly velocity = new THREE.Vector3();
  private readonly keys = new Set<string>();

  private flyTarget: THREE.Vector3 | null = null;
  private flyLookAt: THREE.Vector3 | null = null;

  private readonly forwardVec = new THREE.Vector3();
  private readonly rightVec = new THREE.Vector3();
  private readonly moveIntent = new THREE.Vector3();
  private readonly upVec = new THREE.Vector3(0, 1, 0);

  constructor(
    camera: THREE.PerspectiveCamera,
    canvas: HTMLCanvasElement,
    callbacks: InputControllerCallbacks,
    initialPose?: CameraPose,
  ) {
    this.camera = camera;
    this.canvas = canvas;
    this.callbacks = callbacks;

    this.camera.rotation.order = 'YXZ';
    if (initialPose) {
      this.setPose(initialPose);
    } else {
      this.camera.position.set(0, 2.8, 12.5);
      this.applyOrientation();
    }

    this.bindEvents();
  }

  public setPose(pose: CameraPose): void {
    this.camera.position.set(pose.position[0], pose.position[1], pose.position[2]);
    this.yaw = pose.yaw;
    this.pitch = THREE.MathUtils.clamp(pose.pitch, -MAX_PITCH, MAX_PITCH);
    this.velocity.set(0, 0, 0);
    this.flyTarget = null;
    this.flyLookAt = null;
    this.applyOrientation();
  }

  public getPose(): CameraPose {
    return {
      position: [
        Number(this.camera.position.x.toFixed(3)),
        Number(this.camera.position.y.toFixed(3)),
        Number(this.camera.position.z.toFixed(3)),
      ],
      yaw: Number(this.yaw.toFixed(4)),
      pitch: Number(this.pitch.toFixed(4)),
    };
  }

  public setMode(nextMode: ControlMode): void {
    this.mode = nextMode;
    this.keys.clear();
    if (nextMode === 'dialogue') {
      this.isDraggingLook = false;
      if (document.pointerLockElement === this.canvas) {
        try {
          document.exitPointerLock();
        } catch {
          // Ignore browser pointer lock exit error
        }
      }
    }
  }

  public requestExploreLock(): void {
    if (this.mode !== 'explore') return;
    if (document.pointerLockElement !== this.canvas && typeof this.canvas.requestPointerLock === 'function') {
      try {
        const res = this.canvas.requestPointerLock() as unknown as Promise<void> | undefined;
        if (res && typeof res.catch === 'function') {
          res.catch(() => {
            // Headless / sandbox browsers may reject pointer lock cleanly; drag-look fallback stays active
          });
        }
      } catch {
        // Fallback drag-look stays active
      }
    }
  }

  public isPointerLocked(): boolean {
    return this.pointerLocked;
  }

  public flyToPoint(targetWorldPos: THREE.Vector3, standOffDistance = 3.8): void {
    const dirToCam = this.camera.position.clone().sub(targetWorldPos);
    if (dirToCam.lengthSq() < 0.01) {
      dirToCam.set(0, 0.4, 1);
    }
    dirToCam.normalize();
    const dest = targetWorldPos.clone().addScaledVector(dirToCam, standOffDistance);
    dest.y = Math.max(1.2, Math.min(22, dest.y + 0.35));

    this.flyTarget = dest;
    this.flyLookAt = targetWorldPos.clone();
    this.velocity.set(0, 0, 0);
  }

  private applyOrientation(): void {
    this.camera.rotation.y = this.yaw;
    this.camera.rotation.x = this.pitch;
  }

  private readonly onKeyDown = (e: KeyboardEvent) => {
    const activeTag = document.activeElement?.tagName.toLowerCase();
    const isTypingInInput =
      activeTag === 'input' || activeTag === 'textarea' || activeTag === 'select';

    // Tab switches seamlessly between Explore and Dialogue from anywhere
    if (e.code === 'Tab') {
      e.preventDefault();
      this.callbacks.onModeRequest(this.mode === 'explore' ? 'dialogue' : 'explore');
      return;
    }

    // Enter in Explore mode opens Dialogue mode and focuses the input without submitting
    if (e.code === 'Enter' && this.mode === 'explore' && !isTypingInInput) {
      e.preventDefault();
      this.callbacks.onModeRequest('dialogue');
      return;
    }

    // Escape in Dialogue mode returns to Explore mode
    if (e.code === 'Escape' && this.mode === 'dialogue') {
      e.preventDefault();
      this.callbacks.onModeRequest('explore');
      return;
    }

    if (this.mode !== 'explore' || isTypingInInput) return;

    if (e.code === 'KeyE') {
      e.preventDefault();
      this.callbacks.onRecallTargetedNode();
      return;
    }

    if (e.code === 'KeyF') {
      e.preventDefault();
      this.callbacks.onFocusTargetedNode();
      return;
    }

    if (
      e.code === 'Space' ||
      e.code === 'ArrowUp' ||
      e.code === 'ArrowDown' ||
      e.code === 'ArrowLeft' ||
      e.code === 'ArrowRight'
    ) {
      e.preventDefault();
    }

    this.keys.add(e.code);
  };

  private readonly onKeyUp = (e: KeyboardEvent) => {
    this.keys.delete(e.code);
  };

  private readonly onMouseDown = (e: MouseEvent) => {
    if (e.button !== 0) return;
    if (this.mode === 'dialogue') return;

    if (!this.pointerLocked) {
      this.isDraggingLook = true;
      this.dragMovedDistance = 0;
      this.requestExploreLock();
    } else {
      this.callbacks.onPrimaryActionClick();
    }
  };

  private readonly onMouseUp = (e: MouseEvent) => {
    if (e.button !== 0) return;
    if (this.isDraggingLook && this.dragMovedDistance < 6 && this.mode === 'explore') {
      this.callbacks.onPrimaryActionClick();
    }
    this.isDraggingLook = false;
  };

  private readonly onMouseMove = (e: MouseEvent) => {
    if (this.mode !== 'explore') return;

    const sensitivity = 0.0021;
    if (this.pointerLocked) {
      this.flyLookAt = null;
      this.yaw -= e.movementX * sensitivity;
      this.pitch = THREE.MathUtils.clamp(
        this.pitch - e.movementY * sensitivity,
        -MAX_PITCH,
        MAX_PITCH,
      );
      this.applyOrientation();
    } else if (this.isDraggingLook) {
      this.flyLookAt = null;
      this.dragMovedDistance += Math.abs(e.movementX) + Math.abs(e.movementY);
      this.yaw -= e.movementX * sensitivity * 1.25;
      this.pitch = THREE.MathUtils.clamp(
        this.pitch - e.movementY * sensitivity * 1.25,
        -MAX_PITCH,
        MAX_PITCH,
      );
      this.applyOrientation();
    }
  };

  private readonly onPointerLockChange = () => {
    this.pointerLocked = document.pointerLockElement === this.canvas;
    this.callbacks.onPointerLockChange(this.pointerLocked);
  };

  private readonly onWindowBlur = () => {
    this.keys.clear();
    this.isDraggingLook = false;
  };

  private bindEvents(): void {
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onWindowBlur);
    window.addEventListener('mouseup', this.onMouseUp);
    document.addEventListener('pointerlockchange', this.onPointerLockChange);
    this.canvas.addEventListener('mousedown', this.onMouseDown);
    window.addEventListener('mousemove', this.onMouseMove);
  }

  public update(dt: number): void {
    const safeDt = Math.min(dt, 0.05);

    // Smooth auto-flight toward targeted memory node if active
    if (this.flyTarget && this.flyLookAt) {
      const hasManualMove =
        this.keys.has('KeyW') ||
        this.keys.has('KeyS') ||
        this.keys.has('KeyA') ||
        this.keys.has('KeyD') ||
        this.keys.has('Space') ||
        this.keys.has('KeyC');

      if (hasManualMove) {
        this.flyTarget = null;
        this.flyLookAt = null;
      } else {
        const lerpAlpha = 1 - Math.exp(-5.5 * safeDt);
        this.camera.position.lerp(this.flyTarget, lerpAlpha);

        const dir = this.flyLookAt.clone().sub(this.camera.position).normalize();
        const targetYaw = Math.atan2(-dir.x, -dir.z);
        const targetPitch = THREE.MathUtils.clamp(Math.asin(dir.y), -MAX_PITCH, MAX_PITCH);

        // Shortest angular wrap
        let yawDiff = targetYaw - this.yaw;
        while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
        while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;
        this.yaw += yawDiff * lerpAlpha;
        this.pitch += (targetPitch - this.pitch) * lerpAlpha;
        this.applyOrientation();

        if (this.camera.position.distanceTo(this.flyTarget) < 0.08) {
          this.flyTarget = null;
          this.flyLookAt = null;
        }
        return;
      }
    }

    // Compute movement intent in camera yaw plane + vertical Space / C
    this.moveIntent.set(0, 0, 0);
    if (this.mode === 'explore') {
      this.forwardVec.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw)).normalize();
      this.rightVec.crossVectors(this.forwardVec, this.upVec).normalize();

      if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) {
        this.moveIntent.add(this.forwardVec);
      }
      if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) {
        this.moveIntent.sub(this.forwardVec);
      }
      if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) {
        this.moveIntent.add(this.rightVec);
      }
      if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) {
        this.moveIntent.sub(this.rightVec);
      }
      if (this.keys.has('Space')) {
        this.moveIntent.y += 1;
      }
      if (this.keys.has('KeyC') || this.keys.has('ControlLeft')) {
        this.moveIntent.y -= 1;
      }

      if (this.moveIntent.lengthSq() > 0) {
        this.moveIntent.normalize();
      }
    }

    const isBoosting = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
    const maxSpeed = isBoosting ? 16.5 : 8.2;
    const accel = 1 - Math.exp(-10.5 * safeDt);
    const targetVel = this.moveIntent.multiplyScalar(maxSpeed);
    this.velocity.lerp(targetVel, accel);

    this.camera.position.addScaledVector(this.velocity, safeDt);

    // Enforce vertical floor/ceiling and central core keep-out repulsion
    this.camera.position.y = THREE.MathUtils.clamp(this.camera.position.y, 0.9, 23.5);

    const horizDist = Math.hypot(this.camera.position.x, this.camera.position.z);
    if (horizDist > 42.0) {
      const clampScale = 42.0 / horizDist;
      this.camera.position.x *= clampScale;
      this.camera.position.z *= clampScale;
    }

    const coreCenter = new THREE.Vector3(CORE_ANCHOR[0], CORE_ANCHOR[1], CORE_ANCHOR[2]);
    const fromCore = this.camera.position.clone().sub(coreCenter);
    const coreDist = fromCore.length();
    if (coreDist < 2.8) {
      if (coreDist < 0.001) {
        fromCore.set(0, 0, 1);
      } else {
        fromCore.normalize();
      }
      this.camera.position.copy(coreCenter).addScaledVector(fromCore, 2.8);
    }
  }

  public dispose(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onWindowBlur);
    window.removeEventListener('mouseup', this.onMouseUp);
    document.removeEventListener('pointerlockchange', this.onPointerLockChange);
    this.canvas.removeEventListener('mousedown', this.onMouseDown);
    window.removeEventListener('mousemove', this.onMouseMove);
  }
}
