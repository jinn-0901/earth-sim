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
    this.renderer.toneMappingExposure = 1.12;
    this.textureCache = {};
    this.createSky();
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
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.bias = -0.00018;
    this.sun.shadow.normalBias = 0.035;
    this.sun.shadow.camera.left = -65;
    this.sun.shadow.camera.right = 65;
    this.sun.shadow.camera.top = 65;
    this.sun.shadow.camera.bottom = -65;
    this.scene.add(this.sun);
  }

  mat(color, roughness = 0.88) {
    return new THREE.MeshStandardMaterial({ color, roughness });
  }

  surfaceTexture(name, base, flecks, rx, ry) {
    if (this.textureCache[name]) return this.textureCache[name];
    const c = document.createElement("canvas"); c.width = c.height = 256;
    const g = c.getContext("2d"); g.fillStyle = base; g.fillRect(0,0,256,256);
    let seed = name.length * 7919;
    const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
    for (let i=0;i<4500;i++) { g.globalAlpha=.06+rnd()*.2; g.fillStyle=flecks[Math.floor(rnd()*flecks.length)]; const z=.5+rnd()*2; g.fillRect(rnd()*256,rnd()*256,z,z); }
    g.globalAlpha=1;
    if(name==="sidewalk"){g.strokeStyle="rgba(30,35,33,.2)";g.lineWidth=2;for(let p=0;p<=256;p+=64){g.beginPath();g.moveTo(p,0);g.lineTo(p,256);g.stroke();g.beginPath();g.moveTo(0,p);g.lineTo(256,p);g.stroke();}}
    if(name==="asphalt"){for(let i=0;i<18;i++){g.fillStyle="rgba(10,14,16,.12)";g.beginPath();g.ellipse(rnd()*256,rnd()*256,2+rnd()*7,1+rnd()*3,rnd()*Math.PI,0,Math.PI*2);g.fill();}}
    const t=new THREE.CanvasTexture(c);t.wrapS=t.wrapT=THREE.RepeatWrapping;t.repeat.set(rx,ry);t.colorSpace=THREE.SRGBColorSpace;t.anisotropy=Math.min(8,this.renderer.capabilities.getMaxAnisotropy());this.textureCache[name]=t;return t;
  }

  createSky() {
    const m=new THREE.ShaderMaterial({side:THREE.BackSide,depthWrite:false,uniforms:{top:{value:new THREE.Color("#527b9d")},horizon:{value:new THREE.Color("#d6c9b6")},sun:{value:new THREE.Color("#ffe0b0")}},vertexShader:"varying vec3 v;void main(){vec4 p=modelMatrix*vec4(position,1.0);v=normalize(p.xyz-cameraPosition);gl_Position=projectionMatrix*viewMatrix*p;}",fragmentShader:"uniform vec3 top;uniform vec3 horizon;uniform vec3 sun;varying vec3 v;void main(){float h=max(normalize(v).y,0.0);vec3 c=mix(horizon,top,smoothstep(0.0,0.75,h));float d=max(dot(normalize(v),normalize(vec3(-0.45,0.55,0.3))),0.0);c+=sun*(pow(d,160.0)*1.5+pow(d,8.0)*0.1);gl_FragColor=vec4(c,1.0);}"});
    this.sky=new THREE.Mesh(new THREE.SphereGeometry(190,32,18),m);this.sky.frustumCulled=false;this.scene.add(this.sky);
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
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(240,240), new THREE.MeshStandardMaterial({map:this.surfaceTexture("ground","#777d70",["#596454","#8b8d7a","#a09b83"],18,18),roughness:1}));
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.04;
    ground.receiveShadow = true;
    this.scene.add(ground);
  }

  createRoads() {
    const roadMat = new THREE.MeshStandardMaterial({map:this.surfaceTexture("asphalt","#34383a",["#626566","#202729","#777777"],8,80),roughness:.96});
    const sidewalkMat = new THREE.MeshStandardMaterial({map:this.surfaceTexture("sidewalk","#aaa99f",["#d0cec3","#777a75","#92928a"],12,90),roughness:.94});
    const curbMat = this.mat("#d1cec2");
    const lineMat = new THREE.MeshStandardMaterial({ color: "#e7dfc5", roughness: 0.8 });
    const crossMat = new THREE.MeshStandardMaterial({ color: "#e9e6d9", roughness: 0.9 });
    const addGroundPlane = (w, d, material, x, z, y = 0.01) => {
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, d), material);
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.set(x, y, z);
      mesh.receiveShadow = true;
      this.scene.add(mesh);
      return mesh;
    };

    for (let i = -2; i <= 2; i++) {
      const axis = i * 24;
      addGroundPlane(10.5, 220, roadMat, axis, 0, 0.006);
      addGroundPlane(220, 10.5, roadMat, 0, axis, 0.007);

      [-1, 1].forEach(side => {
        addGroundPlane(2.5, 220, sidewalkMat, axis + side * 6.5, 0, 0.018);
        addGroundPlane(220, 2.5, sidewalkMat, 0, axis + side * 6.5, 0.019);
        addGroundPlane(0.22, 220, curbMat, axis + side * 5.15, 0, 0.035);
        addGroundPlane(220, 0.22, curbMat, 0, axis + side * 5.15, 0.036);
      });

      for (let j = -10; j <= 10; j++) {
        const p = j * 9;
        addGroundPlane(0.13, 3.1, lineMat, axis - 2.55, p, 0.025);
        addGroundPlane(0.13, 3.1, lineMat, axis + 2.55, p, 0.025);
        addGroundPlane(3.1, 0.13, lineMat, p, axis - 2.55, 0.026);
        addGroundPlane(3.1, 0.13, lineMat, p, axis + 2.55, 0.026);
      }

      // Crosswalks at every grid intersection.
      for (const side of [-1, 1]) {
        for (let k = -4; k <= 4; k++) {
          const offset = k * 0.82;
          addGroundPlane(0.48, 3.8, crossMat, axis + side * 7.1, axis + offset, 0.031);
          addGroundPlane(3.8, 0.48, crossMat, axis + offset, axis + side * 7.1, 0.032);
        }
      }
    }

    // Raised pedestrian islands and subtle road-edge markings.
    for (let i = -2; i <= 2; i++) {
      const axis = i * 24;
      [-1, 1].forEach(side => {
        addGroundPlane(0.12, 220, lineMat, axis + side * 4.85, 0, 0.022);
        addGroundPlane(220, 0.12, lineMat, 0, axis + side * 4.85, 0.023);
      });
    }
  }

  createBuildings() {
    const palette = ["#aaa69c", "#929f9f", "#c2b9a8", "#858f91", "#c7c1b5", "#a6a69d", "#b5a99b"];
    const glassMats = [
      new THREE.MeshStandardMaterial({ color: "#49616a", roughness: 0.22, metalness: 0.16 }),
      new THREE.MeshStandardMaterial({ color: "#718b91", roughness: 0.28, metalness: 0.12 }),
      new THREE.MeshStandardMaterial({ color: "#354d57", roughness: 0.2, metalness: 0.2 })
    ];
    let index = 1;
    for (let gx = -2; gx < 2; gx++) {
      for (let gz = -2; gz < 2; gz++) {
        const cx = gx * 24 + 12;
        const cz = gz * 24 + 12;
        for (let i = 0; i < 5; i++) {
          const x = cx + (rand(index++) - 0.5) * 10;
          const z = cz + (rand(index++) - 0.5) * 10;
          const w = 4.5 + rand(index++) * 4.5;
          const d = 4.5 + rand(index++) * 4.5;
          const h = 7 + rand(index++) * 27;
          const floors = Math.max(2, Math.floor(h / 3));
          const wallColor = palette[Math.floor(rand(index++) * palette.length)];
          const building = this.box(w,h,d,wallColor,x,0,z);
          building.material = new THREE.MeshStandardMaterial({map:this.surfaceTexture("facade-"+Math.floor(rand(index++)*5),wallColor,["#ffffff","#777777","#a5a5a5"],2,Math.max(2,h/4)),color:wallColor,roughness:.92});
          this.buildings.push(building);

          const roof = this.box(w * 0.82, 0.18, d * 0.82, "#737b79", x, h, z, false);
          roof.castShadow = false;
          const glassMat = glassMats[Math.floor(rand(index++) * glassMats.length)];
          const colsFront = Math.max(2, Math.floor(w / 1.15));
          const colsSide = Math.max(2, Math.floor(d / 1.15));

          for (let floor = 0; floor < floors; floor++) {
            const y = 1.35 + floor * 2.65;
            for (let col = 0; col < colsFront; col++) {
              const px = x - w / 2 + (col + 0.5) * w / colsFront;
              const pane = new THREE.Mesh(new THREE.BoxGeometry(0.68, 1.12, 0.065), glassMat);
              pane.position.set(px, y, z + d / 2 + 0.045);
              this.scene.add(pane);
              const sill = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.08, 0.12), this.mat("#777d79"));
              sill.position.set(px, y - 0.61, z + d / 2 + 0.07);
              this.scene.add(sill);
            }
            for (let col = 0; col < colsSide; col++) {
              const pz = z - d / 2 + (col + 0.5) * d / colsSide;
              const pane = new THREE.Mesh(new THREE.BoxGeometry(0.065, 1.12, 0.68), glassMat);
              pane.position.set(x + w / 2 + 0.045, y, pz);
              this.scene.add(pane);
            }
          }

          // Rooftop utility equipment gives buildings a less block-like silhouette.
          const unit = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.55, 0.7), this.mat("#777d7a"));
          unit.position.set(x + w * 0.22, h + 0.35, z - d * 0.18);
          unit.castShadow = true;
          this.scene.add(unit);

          // A few buildings get shallow balconies.
          if (rand(index++) > 0.48 && h > 12) {
            for (let floor = 1; floor < Math.min(floors, 5); floor++) {
              const balcony = new THREE.Mesh(new THREE.BoxGeometry(w * 0.72, 0.1, 0.62), this.mat("#777f7d"));
              balcony.position.set(x, floor * 2.65 + 0.65, z + d / 2 + 0.28);
              balcony.castShadow = true;
              this.scene.add(balcony);
              const rail = new THREE.Mesh(new THREE.BoxGeometry(w * 0.72, 0.36, 0.055), this.mat("#596564"));
              rail.position.set(x, floor * 2.65 + 0.86, z + d / 2 + 0.57);
              this.scene.add(rail);
            }
          }
        }
      }
    }
    this.addShop(7, 0, -7, "#b77e59", "CAFE");
    this.addShop(-7, 0, 7, "#718c9a", "STORE");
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
    const metal = this.mat("#454e4d", 0.62);
    const warmLamp = new THREE.MeshStandardMaterial({ color: "#f4dca7", emissive: "#f0c77d", emissiveIntensity: 0.25 });
    const treeTrunk = this.mat("#62503e");
    const treeLeaves = [this.mat("#496d55"), this.mat("#5d795b"), this.mat("#718363")];

    // Trees are kept inside blocks rather than placed over roads.
    for (let i = 0; i < 54; i++) {
      const x = (rand(i + 100) - 0.5) * 190;
      const z = (rand(i + 200) - 0.5) * 190;
      if (Math.abs(x / 24 - Math.round(x / 24)) < 0.42 || Math.abs(z / 24 - Math.round(z / 24)) < 0.42) continue;
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.2, 2.3, 8), treeTrunk);
      trunk.position.set(x, 1.15, z);
      trunk.castShadow = true;
      this.scene.add(trunk);
      const crown = new THREE.Mesh(new THREE.IcosahedronGeometry(1.25 + rand(i + 300) * 0.45, 1), treeLeaves[i % treeLeaves.length]);
      crown.position.set(x, 2.85, z);
      crown.castShadow = true;
      this.scene.add(crown);
    }

    // Street lamps along the sidewalks.
    for (let axisIndex = -2; axisIndex <= 2; axisIndex++) {
      const axis = axisIndex * 24;
      for (let p = -84; p <= 84; p += 28) {
        for (const side of [-1, 1]) {
          const x = axis + side * 7.7;
          const z = p;
          const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.11, 5.2, 8), metal);
          pole.position.set(x, 2.6, z);
          pole.castShadow = true;
          this.scene.add(pole);
          const arm = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.09, 0.09), metal);
          arm.position.set(x - side * 0.42, 5.05, z);
          this.scene.add(arm);
          const fixture = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.16, 0.3), warmLamp);
          fixture.position.set(x - side * 0.82, 4.98, z);
          this.scene.add(fixture);
        }
      }
    }

    // Benches and bins make sidewalks feel occupied.
    for (let i = 0; i < 12; i++) {
      const x = (i % 4 - 1.5) * 24 + (i % 2 ? 7.5 : -7.5);
      const z = (Math.floor(i / 4) - 1) * 42;
      const seat = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.12, 0.48), this.mat("#80664d"));
      seat.position.set(x, 0.55, z);
      this.scene.add(seat);
      const back = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.58, 0.1), this.mat("#80664d"));
      back.position.set(x, 0.86, z - 0.2);
      this.scene.add(back);
      const bin = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.28, 0.8, 10), metal);
      bin.position.set(x + 1.35, 0.4, z + 0.5);
      this.scene.add(bin);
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
    this.sun.intensity = 0.18 + daylight * 2.65;
    this.ambient.intensity = 0.42 + daylight * 1.48;
    const night = daylight < 0.3;
    const sky = night ? "#101d30" : daylight < 0.55 ? "#b58d78" : "#a9c4d2";
    this.scene.background.set(sky); this.scene.fog.color.set(sky);
    this.scene.fog.near = night ? 34 : 48; this.scene.fog.far = night ? 145 : 190;
    this.sky.material.uniforms.top.value.set(night ? "#101d30" : daylight < 0.55 ? "#665d6b" : "#527b9d");
    this.sky.material.uniforms.horizon.value.set(night ? "#344253" : daylight < 0.55 ? "#d4a17e" : "#d6c9b6");
    this.sky.material.uniforms.sun.value.set(night ? "#9bb8e5" : "#ffe0b0");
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
