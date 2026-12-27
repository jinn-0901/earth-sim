import * as THREE from "three";

const rand = (n) => {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};

export class GameWorld {
  constructor(canvas, onStatus) {
    this.canvas = canvas;
    this.onStatus = onStatus;
    this.keys = {};
    this.clock = new THREE.Clock();
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color("#9eb9c5");
    this.scene.fog = new THREE.Fog("#9eb9c5", 48, 175);
    this.camera = new THREE.PerspectiveCamera(62, 1, 0.1, 500);
    this.camera.position.set(0, 8, 13);
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.worldTime = 9.5;
    this.isDriving = false;
    this.speed = 0;
    this.playerPosition = new THREE.Vector3(0, 0, 7);
    this.playerYaw = 0;
    this.cameraYaw = Math.PI;
    this.cameraPitch = 0.28;
    this.cameraDistance = 8.5;
    this.npcs = [];
    this.buildings = [];
    this.createLights();
    this.createGround();
    this.createRoads();
    this.createBuildings();
    this.createStreetProps();
    this.createPlayer();
    this.createVehicle();
    this.createNPCs();
    this.resize();
    this.animate = this.animate.bind(this);
    this.frame = requestAnimationFrame(this.animate);
  }

  createLights() {
    this.ambient = new THREE.HemisphereLight("#e5f2ff", "#52615a", 2.1);
    this.scene.add(this.ambient);
    this.sun = new THREE.DirectionalLight("#fff1d5", 2.5);
    this.sun.position.set(-35, 55, 24);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(1024, 1024);
    this.sun.shadow.camera.left = -65;
    this.sun.shadow.camera.right = 65;
    this.sun.shadow.camera.top = 65;
    this.sun.shadow.camera.bottom = -65;
    this.scene.add(this.sun);
  }

  mat(color, roughness = 0.88) {
    return new THREE.MeshStandardMaterial({ color, roughness });
  }

  box(w, h, d, color, x, y, z, cast = true) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), this.mat(color));
    mesh.position.set(x, y + h / 2, z);
    mesh.castShadow = cast;
    mesh.receiveShadow = true;
    this.scene.add(mesh);
    return mesh;
  }

  createGround() {
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(240, 240), this.mat("#78867b"));
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.04;
    ground.receiveShadow = true;
    this.scene.add(ground);
  }

  createRoads() {
    const roadMat = this.mat("#343a3e");
    const sidewalkMat = this.mat("#b5b5a9");
    for (let i = -2; i <= 2; i++) {
      const x = i * 24;
      const vertical = new THREE.Mesh(new THREE.PlaneGeometry(10, 210), roadMat);
      vertical.rotation.x = -Math.PI / 2;
      vertical.position.set(x, 0.005, 0);
      this.scene.add(vertical);
      const horizontal = new THREE.Mesh(new THREE.PlaneGeometry(210, 10), roadMat);
      horizontal.rotation.x = -Math.PI / 2;
      horizontal.position.set(0, 0.006, x);
      this.scene.add(horizontal);
      [-1, 1].forEach(side => {
        const walkV = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 210), sidewalkMat);
        walkV.rotation.x = -Math.PI / 2;
        walkV.position.set(x + side * 6.2, 0.02, 0);
        this.scene.add(walkV);
        const walkH = new THREE.Mesh(new THREE.PlaneGeometry(210, 2.2), sidewalkMat);
        walkH.rotation.x = -Math.PI / 2;
        walkH.position.set(0, 0.02, x + side * 6.2);
        this.scene.add(walkH);
      });
      for (let j = -9; j <= 9; j++) {
        const dash = new THREE.Mesh(new THREE.PlaneGeometry(0.18, 2.8), this.mat("#d9d4b8"));
        dash.rotation.x = -Math.PI / 2;
        dash.position.set(x, 0.025, j * 8);
        this.scene.add(dash);
        const dash2 = dash.clone();
        dash2.position.set(j * 8, 0.025, x);
        dash2.rotation.z = Math.PI / 2;
        this.scene.add(dash2);
      }
    }
  }

  createBuildings() {
    const palette = ["#b8b2a5", "#9caaa9", "#c3b9a7", "#8f9da2", "#c7c2b8", "#a9aaa0"];
    let index = 1;
    for (let gx = -2; gx < 2; gx++) {
      for (let gz = -2; gz < 2; gz++) {
        const cx = gx * 24 + 12;
        const cz = gz * 24 + 12;
        for (let i = 0; i < 5; i++) {
          const x = cx + (rand(index++) - 0.5) * 10;
          const z = cz + (rand(index++) - 0.5) * 10;
          const w = 4 + rand(index++) * 5;
          const d = 4 + rand(index++) * 5;
          const h = 5 + rand(index++) * 24;
          const building = this.box(w, h, d, palette[Math.floor(rand(index++) * palette.length)], x, 0, z);
          this.buildings.push(building);
          const roof = this.box(w * 0.72, 0.22, d * 0.72, "#69777a", x, h, z, false);
          roof.castShadow = false;
          const glassMat = new THREE.MeshStandardMaterial({ color:"#526d78", roughness:0.28, metalness:0.18 });
          const cols=Math.max(2,Math.floor(w/1.25));
          const rows=Math.max(2,Math.floor(h/2.3));
          for(let row=0;row<rows;row++){
            for(let col=0;col<cols;col++){
              const pane=new THREE.Mesh(new THREE.BoxGeometry(0.58,0.92,0.055),glassMat);
              pane.position.set(x-w/2+(col+0.5)*w/cols,1.25+row*(h-1.8)/rows,z+d/2+0.035);
              this.scene.add(pane);
              const sidePane=new THREE.Mesh(new THREE.BoxGeometry(0.055,0.92,0.58),glassMat);
              sidePane.position.set(x+w/2+0.035,1.25+row*(h-1.8)/rows,z-d/2+(col+0.5)*d/cols);
              this.scene.add(sidePane);
            }
          }
        }
      }
    }
    this.addShop(7, 0, -7, "#d5a16f", "CAFE");
    this.addShop(-7, 0, 7, "#829eae", "STORE");
  }

  addShop(x, y, z, color, label) {
    const shop = this.box(8, 4.2, 6, color, x, y, z);
    shop.userData.label = label;
    const awning = this.box(8.4, 0.35, 1.4, "#f0e6d4", x, 3.1, z + 3.3, false);
    awning.castShadow = false;
    const sign = this.box(5.5, 0.75, 0.18, "#334c50", x, 3.7, z + 3.12, false);
    sign.castShadow = false;
  }

  createStreetProps() {
    for (let i = 0; i < 42; i++) {
      const x = (rand(i + 100) - 0.5) * 190;
      const z = (rand(i + 200) - 0.5) * 190;
      if (Math.abs((x / 24) - Math.round(x / 24)) < 0.38 || Math.abs((z / 24) - Math.round(z / 24)) < 0.38) continue;
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.22, 2.2, 7), this.mat("#68513d"));
      trunk.position.set(x, 1.1, z);
      trunk.castShadow = true;
      this.scene.add(trunk);
      const crown = new THREE.Mesh(new THREE.IcosahedronGeometry(1.35, 1), this.mat(i % 2 ? "#557b60" : "#66856a"));
      crown.position.set(x, 2.8, z);
      crown.castShadow = true;
      this.scene.add(crown);
    }
  }

  makePerson(color, scale = 1) {
    const group = new THREE.Group();
    const skin = this.mat("#d7ad91",0.92);
    const shirt = this.mat(color,0.78);
    const pants = this.mat("#303b46",0.9);
    const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.29*scale,0.62*scale,5,10),shirt);
    torso.position.y=1.12*scale; torso.castShadow=true; group.add(torso);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.22*scale,18,14),skin);
    head.position.y=1.72*scale; head.castShadow=true; group.add(head);
    const hair = new THREE.Mesh(new THREE.SphereGeometry(0.225*scale,16,10,0,Math.PI*2,0,Math.PI*0.48),this.mat("#292827"));
    hair.position.y=1.79*scale; group.add(hair);
    [-1,1].forEach(side=>{
      const arm=new THREE.Mesh(new THREE.CapsuleGeometry(0.095*scale,0.48*scale,4,8),shirt);
      arm.position.set(side*0.37*scale,1.12*scale,0); arm.rotation.z=side*-0.12; arm.castShadow=true; group.add(arm);
      const leg=new THREE.Mesh(new THREE.CapsuleGeometry(0.12*scale,0.48*scale,4,8),pants);
      leg.position.set(side*0.14*scale,0.43*scale,0); leg.castShadow=true; group.add(leg);
      const shoe=new THREE.Mesh(new THREE.BoxGeometry(0.23*scale,0.12*scale,0.34*scale),this.mat("#202326"));
      shoe.position.set(side*0.14*scale,0.13*scale,0.06*scale); group.add(shoe);
    });
    return group;
  }

  createPlayer() {
    this.player = this.makePerson("#3c7f80", 1);
    this.player.position.copy(this.playerPosition);
    this.scene.add(this.player);
  }

  createVehicle() {
    this.vehicle = new THREE.Group();
    const paint = this.mat("#c6382f", 0.34);
    const glass = new THREE.MeshStandardMaterial({ color: "#8fb8c4", roughness: 0.18, metalness: 0.28 });
    const dark = this.mat("#171d20", 0.72);
    const body = new THREE.Mesh(new THREE.BoxGeometry(2.12, 0.72, 4.35), paint);
    body.position.y = 0.78; body.castShadow = true; body.receiveShadow = true; this.vehicle.add(body);
    const hood = new THREE.Mesh(new THREE.BoxGeometry(1.98, 0.22, 1.12), paint);
    hood.position.set(0, 1.16, 1.42); this.vehicle.add(hood);
    const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.72, 0.88, 2.05), glass);
    cabin.position.set(0, 1.52, -0.18); cabin.castShadow = true; this.vehicle.add(cabin);
    const roof = new THREE.Mesh(new THREE.BoxGeometry(1.68, 0.12, 1.9), paint);
    roof.position.set(0, 2.0, -0.2); this.vehicle.add(roof);
    [-0.72,0.72].forEach(x=>{
      const headlight = new THREE.Mesh(new THREE.BoxGeometry(0.48,0.2,0.08), new THREE.MeshStandardMaterial({color:"#fff2c5",emissive:"#ffe3a0",emissiveIntensity:0.55}));
      headlight.position.set(x,0.92,2.2); this.vehicle.add(headlight);
      const tail = new THREE.Mesh(new THREE.BoxGeometry(0.42,0.2,0.08), new THREE.MeshStandardMaterial({color:"#e74b3e",emissive:"#9c100b",emissiveIntensity:0.5}));
      tail.position.set(x,0.9,-2.2); this.vehicle.add(tail);
    });
    const bumper = new THREE.Mesh(new THREE.BoxGeometry(2.16,0.16,0.16), dark);
    bumper.position.set(0,0.42,2.18); this.vehicle.add(bumper);
    [-1,1].forEach(x=>[-1.38,1.38].forEach(z=>{
      const tire = new THREE.Mesh(new THREE.CylinderGeometry(0.43,0.43,0.27,20), dark);
      tire.rotation.z=Math.PI/2; tire.position.set(x,0.43,z); tire.castShadow=true; this.vehicle.add(tire);
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.2,0.2,0.285,16), this.mat("#9ba3a5",0.35));
      hub.rotation.z=Math.PI/2; hub.position.set(x*1.015,0.43,z); this.vehicle.add(hub);
    }));
    this.vehicle.position.set(0, 0, 11);
    this.vehicle.visible = true;
    this.scene.add(this.vehicle);
  }

  createNPCs() {
    const colors = ["#d18c64", "#6e91a6", "#9b83aa", "#d0b66d", "#779d80", "#bd7777"];
    for (let i = 0; i < 18; i++) {
      const npc = this.makePerson(colors[i % colors.length], 0.9);
      const angle = rand(i + 400) * Math.PI * 2;
      const radius = 9 + rand(i + 500) * 42;
      npc.position.set(Math.cos(angle) * radius, 0, Math.sin(angle) * radius);
      npc.userData = { phase: rand(i + 600) * Math.PI * 2, pace: 0.45 + rand(i + 700) * 0.45, homeX: npc.position.x, homeZ: npc.position.z };
      this.npcs.push(npc);
      this.scene.add(npc);
    }
  }

  setLocation(city, district) {
    this.onStatus?.({ location: city + " · " + district });
  }

  toggleVehicle() {
    if (this.isDriving) {
      this.isDriving = false;
      this.player.visible = true;
      this.playerPosition.copy(this.vehicle.position).add(new THREE.Vector3(2.7, 0, 0));
      this.player.position.copy(this.playerPosition);
      this.onStatus?.({ message: "차량에서 내렸습니다." });
    } else {
      const distance = this.playerPosition.distanceTo(this.vehicle.position);
      if (distance > 9) {
        this.onStatus?.({ message: "차량 가까이 이동한 뒤 E를 누르세요." });
        return;
      }
      this.isDriving = true;
      this.player.visible = false;
      this.onStatus?.({ message: "차량에 탑승했습니다." });
    }
  }

  resize() {
    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
  }

  update(dt) {
    const forward = (this.keys.KeyW || this.keys.ArrowUp ? 1 : 0) - (this.keys.KeyS || this.keys.ArrowDown ? 1 : 0);
    const turn = (this.keys.KeyD || this.keys.ArrowRight ? 1 : 0) - (this.keys.KeyA || this.keys.ArrowLeft ? 1 : 0);
    if (this.isDriving) {
      this.speed += forward * 17 * dt;
      this.speed *= Math.pow(0.985, dt * 60);
      this.speed = THREE.MathUtils.clamp(this.speed, -7, 22);
      this.vehicle.rotation.y -= turn * dt * (0.9 + Math.abs(this.speed) * 0.045) * Math.sign(this.speed || 1);
      const direction = new THREE.Vector3(Math.sin(this.vehicle.rotation.y), 0, Math.cos(this.vehicle.rotation.y));
      this.vehicle.position.addScaledVector(direction, this.speed * dt);
      this.vehicle.position.x = THREE.MathUtils.clamp(this.vehicle.position.x, -105, 105);
      this.vehicle.position.z = THREE.MathUtils.clamp(this.vehicle.position.z, -105, 105);
      if (this.keys.Space) this.speed *= 0.9;
    } else {
      const moving = forward !== 0 || turn !== 0;
      if (moving) {
        const moveYaw = this.cameraYaw;
        const forwardVector = new THREE.Vector3(-Math.sin(moveYaw), 0, -Math.cos(moveYaw));
        const rightVector = new THREE.Vector3(Math.cos(moveYaw), 0, -Math.sin(moveYaw));
        const direction = forwardVector.multiplyScalar(forward).add(rightVector.multiplyScalar(turn)).normalize();
        this.playerYaw = Math.atan2(direction.x, direction.z);
        const pace = this.keys.ShiftLeft ? 9 : 5;
        this.playerPosition.addScaledVector(direction, pace * dt);
        this.playerPosition.x = THREE.MathUtils.clamp(this.playerPosition.x, -105, 105);
        this.playerPosition.z = THREE.MathUtils.clamp(this.playerPosition.z, -105, 105);
        this.player.rotation.y = this.playerYaw;
      }
      this.player.position.copy(this.playerPosition);
    }

    const target = this.isDriving ? this.vehicle.position : this.playerPosition;
    const yaw = this.isDriving ? this.vehicle.rotation.y : this.playerYaw;
    const orbitYaw = this.cameraYaw + (this.isDriving ? this.vehicle.rotation.y : 0);
    const horizontal = Math.cos(this.cameraPitch) * this.cameraDistance;
    const offset = new THREE.Vector3(Math.sin(orbitYaw) * horizontal, 2.2 + Math.sin(this.cameraPitch) * this.cameraDistance, Math.cos(orbitYaw) * horizontal);
    const desired = target.clone().add(offset);
    this.camera.position.lerp(desired, 1 - Math.pow(0.001, dt));
    this.camera.lookAt(target.x, target.y + (this.isDriving ? 1.1 : 1.35), target.z);

    this.npcs.forEach((npc, i) => {
      const p = npc.userData;
      const t = this.clock.elapsedTime * p.pace + p.phase;
      npc.position.x = p.homeX + Math.sin(t) * 2.3;
      npc.position.z = p.homeZ + Math.cos(t * 0.7) * 2.3;
      npc.rotation.y = Math.atan2(Math.cos(t), -Math.sin(t * 0.7));
    });

    this.worldTime = (this.worldTime + dt * 0.035) % 24;
    const daylight = Math.max(0.18, Math.sin((this.worldTime - 6) / 12 * Math.PI));
    this.sun.intensity = 0.35 + daylight * 2.3;
    this.ambient.intensity = 0.7 + daylight * 1.3;
    const night = daylight < 0.3;
    const sky = night ? "#17283a" : daylight < 0.55 ? "#bd9c83" : "#9eb9c5";
    this.scene.background.set(sky);
    this.scene.fog.color.set(sky);
  }

  animate() {
    this.frame = requestAnimationFrame(this.animate);
    const dt = Math.min(this.clock.getDelta(), 0.05);
    this.update(dt);
    this.renderer.render(this.scene, this.camera);
  }

  destroy() {
    cancelAnimationFrame(this.frame);
    this.renderer.dispose();
    this.scene.traverse(obj => {
      if (obj.geometry) obj.geometry.dispose();
      if (obj.material) {
        if (Array.isArray(obj.material)) obj.material.forEach(m => m.dispose());
        else obj.material.dispose();
      }
    });
  }
}
