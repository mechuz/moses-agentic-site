/* Moses Agentic: the Agentic Capital Markets floor (Max, December 22, 2026).
   You walk onto the floor and Marius comes up, introduces his team and asks what you are looking to do. Pick, and he
   walks you to that desk, where the desk asks for the deal and sends it to the lead system. Or scroll to walk on your own.
   How it works: one picture of the room is laid over simple 3D walls, floor and glass, the city sits far behind the
   glass, each desk is a picture on its own 3D shape, and Marius is a cut-out film of himself standing in it (WebGL 2).
   Numbers are metres, with your eyes at height 0, and picture points in the first 1920 x 1084 picture.
   The people are AI agents and the page says so. Without WebGL 2, or with less motion asked for, the same
   desks show as a still picture and a list. */
(function () {
  "use strict";
  var ROOT = document.getElementById("floor"); if (!ROOT) return;
  var BASE = "/finance/floor/", ENDPOINT = "https://hooks.zapier.com/hooks/catch/27563206/tHNY93KrYmljtGhD/";
  var $ = function (s) { return ROOT.querySelector(s); }, $$ = function (s) { return [].slice.call(ROOT.querySelectorAll(s)); };
  var stage = $(".fl-stage"), cv = $(".fl-view"), panel = $("#ofPanel"), soundB = $("#ofSound"), hintT = $("#flHint");
  var calm = matchMedia("(prefers-reduced-motion: reduce)").matches || !!(navigator.connection && navigator.connection.saveData);
  var clamp = function (x, a, b) { return x < a ? a : x > b ? b : x; }, ease = function (a, b, x) { x = clamp((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); }, mix = function (a, b, t) { return a + (b - a) * t; };

  /* ------------------------------------------------------------------ the desks: where each one stands in the picture
     box: its cut-out [x, y, w, h]; z: how far off its front stands; high: the desktop below your eyes; u: its left and right
     edge in the picture (the ends are round, half a metre deep); rim: the outline of the end on the aisle, from the top down; who, head: the person */
  var F = 1280, CX = 960, CY = 366, EYE = 1.5;
  var DESKS = [
    { id: "cre", row: 0, side: -1, box: [-290, 350, 920, 613], z: 3.653, high: 0.816, u: [-250.0, 593.6], rim: [591.4, 592.7, 593.6, 594.1, 594.5, 594.5, 594.1, 593.6, 593.2, 593.2], who: 236.7, head: 377.4 },
    { id: "ci", row: 0, side: 1, box: [1270, 350, 920, 613], z: 3.571, high: 0.801, u: [1324.4, 2182.8], rim: [1330.2, 1328.8, 1327.5, 1326.2, 1325.3, 1324.4, 1324.4, 1324.4, 1324.4, 1325.7], who: 1697.7, head: 380.5 },
    { id: "sales", row: 1, side: -1, box: [300, 340, 507, 338], z: 6.589, high: 0.729, u: [358.2, 773.6], rim: [770.1, 770.9, 771.6, 772.3, 773.1, 773.8, 774.6, 774.3, 772.8, 770.6], who: 557.7, head: 364.3 },
    { id: "lease", row: 1, side: 1, box: [1130, 340, 507, 338], z: 6.578, high: 0.724, u: [1159.0, 1577.1], rim: [1164.9, 1164.2, 1163.2, 1162.2, 1160.9, 1159.5, 1158.5, 1158.2, 1158.7, 1160.9], who: 1363.2, head: 360.3 },
    { id: "research", row: 2, side: -1, box: [455, 335, 432, 288], z: 9.412, high: 0.653, u: [478.2, 850.3], rim: [848.0, 848.4, 849.0, 849.7, 850.1, 850.5, 850.5, 850.3, 850.1, 848.4], who: 697.7, head: 360.7 },
    { id: "uw", row: 2, side: 1, box: [1050, 335, 432, 288], z: 9.538, high: 0.672, u: [1079.5, 1442.3], rim: [1081.6, 1080.6, 1079.7, 1079.3, 1079.3, 1079.3, 1079.3, 1079.5, 1079.5, 1081.2], who: 1211.4, head: 365.4 }];
  DESKS.forEach(function (d) {
    d.zp = d.z + .75; d.x = (d.who - CX) * d.zp / F; d.y = (CY - d.head) * d.zp / F; d.edge = (d.u[d.side < 0 ? 1 : 0] - CX) * (d.z + .5) / F; d.far = (d.u[d.side < 0 ? 0 : 1] - CX) * (d.z + .5) / F;
    d.front = function (u) { var t = clamp((u - d.u[0]) / (d.u[1] - d.u[0]), 0, 1), e = clamp(1 - Math.min(t, 1 - t) / .19, 0, 1); return d.z + .5 * (1 - Math.sqrt(1 - e * e)); };
    d.label = $('[data-desk="' + d.id + '"]'); d.card = $("#desk-" + d.id); d.name = d.label.querySelector("b").textContent; d.person = d.label.querySelector(".fl-by").textContent;
  });
  var desk = function (id) { return DESKS.filter(function (d) { return d.id === id; })[0]; };

  /* ------------------------------------------------------------------ WebGL */
  var gl = null, P = {}, room, lamps, logo, ready = false, dead = false, tex = {};
  var VS = "#version 300 es\nin vec3 a;in vec4 b;uniform mat4 m;uniform vec2 at;out vec3 p;out vec4 k;void main(){p=a;k=b;gl_Position=m*vec4(a.x+at.x,a.y,a.z+at.y,1.);}",
    /* the room is laid in lengths; the joint you are just crossing is moved behind you, or that length goes wrong for one frame */
    VR = VS.replace("p=a;k=b;gl_Position=m*vec4(a.x+at.x,a.y,a.z+at.y,1.);", "vec3 q=a;float w=(m*vec4(a,1.)).w;if(abs(w)<.12)q.z-=.12+w;p=q;k=b;gl_Position=m*vec4(q,1.);");
  var PIC = "vec2 pic(vec3 q){return vec2(960.+1280.*q.x/q.z,366.-1280.*q.y/q.z);}";
  var FS = {
    /* the first picture of the room, thrown back onto the walls it came from; k.x: 0 floor, 1 wall or ceiling, 2 glass */
    room: "#version 300 es\nprecision highp float;in vec3 p;in vec4 k;uniform sampler2D t,c,h;uniform vec3 cam;uniform vec2 f[10];out vec4 o;" + PIC +
      "void main(){vec3 q=p;if(k.w>.5){if(q.z<k.y)q.z=2.*k.y-q.z;}else q.z=max(q.z,k.y);vec2 u=pic(q);if(k.x<.5){if(u.x<-256.)u.x=-512.-u.x;if(u.x>2194.)u.x=4388.-u.x;}else u.x=clamp(u.x,-258.,2196.);vec3 r=texture(t,(u-vec2(-290.,-166.))/vec2(2500.,1250.)).rgb;if(k.x<.5)r*=1.-texture(h,vec2(p.x+6.5,p.z-1.)/13.).r*vec3(1.,.98,.96);" +
      "if(k.x>1.5&&u.x>479.&&u.x<1437.){float vb=366.+1920./p.z,w=max(fwidth(u.x),.35);if(u.y>133.&&u.y<vb+2.){vec3 d=p-cam;vec3 g=cam+d*((55.-cam.z)/d.z);vec2 cu=(pic(g)-vec2(440.7,40.4))/vec2(1240.,452.6);cu.x=abs(cu.x);r=texture(c,cu).rgb;" +
      "float s=0.,l=0.;for(int i=0;i<10;i++){float e=smoothstep(f[i].x-w,f[i].x+w*.3,u.x)*(1.-smoothstep(f[i].y-w*.3,f[i].y+w,u.x));s=max(s,e);l+=e*smoothstep(f[i].x,f[i].y,u.x);}" +
      "s=max(s,max(smoothstep(vb-2.5-w,vb-2.5,u.y),1.-smoothstep(136.,136.+w,u.y)));r=mix(r,vec3(.115,.125,.14)+.07*l,s);}}o=vec4(r,1.);}",
    /* a desk: its own picture; around the round end, where the picture stops, the oak carries on (k: picture point, 1, shade) */
    desk: "#version 300 es\nprecision highp float;in vec3 p;in vec4 k;uniform sampler2D t;uniform vec4 box;out vec4 o;" + PIC + "void main(){vec2 u=k.z>.5?k.xy:pic(p);o=texture(t,(u-box.xy)/box.zw);o.rgb*=1.-k.w;}",
    /* Marius: colour on the left half of his film, his outline on the right; two films while one gives way to the next */
    man: "#version 300 es\nprecision highp float;in vec3 p;in vec4 k;uniform sampler2D t,c,w;uniform vec4 mx;uniform vec2 hd;out vec4 o;vec4 one(sampler2D s,vec2 u){float m=clamp((texture(s,vec2(.5+u.x*.5,u.y)).g-.06)/.88,0.,1.);return vec4(texture(s,vec2(u.x*.5,u.y)).rgb*m,m);}" +
      "void main(){vec2 u=k.xy;float q=mx.x;vec4 r;if(q>=1.){r=one(c,clamp(u,vec2(.004),vec2(.996)));}else{" +
      /* one pose becomes the next: rows run from the top of the head to the soles, and the outline slides across while the pictures blend */
      "float b=.9766,h=(b-u.y)/(b-mix(hd.x,hd.y,q));vec4 e=texture(w,vec2(clamp(1.-h,.004,.996),.5));float l=e.x+q*e.z,g=e.y+q*e.w,s=clamp((u.x-l)/max(g-l,.02),0.,1.),d=mix(e.z,e.w,s);vec2 a=vec2(u.x-q*d,b-h*(b-hd.x)),z=vec2(u.x+(1.-q)*d,b-h*(b-hd.y));r=mix(one(t,clamp(a,vec2(.004),vec2(.996))),one(c,clamp(z,vec2(.004),vec2(.996))),smoothstep(.15,.85,q));}r.rgb*=vec3(1.03,1.005,.97);o=r*mx.y*(mx.z>0.?mx.z*max(0.,1.-k.z*2.2):1.);}",
    shade: "#version 300 es\nprecision highp float;in vec3 p;in vec4 k;uniform vec4 mx,ft;out vec4 o;void main(){vec2 l=k.xy-ft.xy,r=k.xy-ft.zw,a=l/vec2(.15,.17),b=r/vec2(.15,.17),e=(k.xy-(ft.xy+ft.zw)*.5)/vec2(.34+abs(ft.z-ft.x)*.5,.42);float s=1.-(1.-.46*mx.x*exp(-dot(a,a)))*(1.-.46*mx.w*exp(-dot(b,b)))*(1.-.3*exp(-dot(e,e)));o=vec4(vec3(.05,.045,.05)*s,s)*mx.y*mx.z;}",
    plain: "#version 300 es\nprecision highp float;in vec3 p;in vec4 k;uniform sampler2D t;uniform float pict;out vec4 o;void main(){o=pict>.5?texture(t,k.xy):vec4(k.rgb*k.a,k.a);}" };
  function prog(fs, vs) {
    var g = gl.createProgram(); [[gl.VERTEX_SHADER, vs || VS], [gl.FRAGMENT_SHADER, fs]].forEach(function (s) { var h = gl.createShader(s[0]); gl.shaderSource(h, s[1]); gl.compileShader(h); if (!gl.getShaderParameter(h, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(h)); gl.attachShader(g, h); });
    gl.bindAttribLocation(g, 0, "a"); gl.bindAttribLocation(g, 1, "b"); gl.linkProgram(g); if (!gl.getProgramParameter(g, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(g));
    var u = {}; return { g: g, u: function (n) { return n in u ? u[n] : (u[n] = gl.getUniformLocation(g, n)); } };
  }
  /* vertices are [x, y, z, k, k, k, k] */
  function mesh(v, ix) {
    var o = { n: ix.length, a: gl.createVertexArray() }; gl.bindVertexArray(o.a); gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(v), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 28, 0); gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 28, 12);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(ix), gl.STATIC_DRAW); gl.bindVertexArray(null); return o;
  }
  function draw(o) { gl.bindVertexArray(o.a); gl.drawElements(gl.TRIANGLES, o.n, gl.UNSIGNED_SHORT, 0); }
  function quads() { var v = [], ix = []; return { add: function (q, k) { var n = v.length / 7; q.forEach(function (c, i) { var e = k[i] && k[i].length ? k[i] : k; v.push(c[0], c[1], c[2], e[0], e[1], e[2] || 0, e[3] || 0); }); ix.push(n, n + 1, n + 2, n, n + 2, n + 3); }, done: function () { return mesh(v, ix); } }; }
  /* floor, ceiling, windows, side walls, and the long oak planters with the sofas in front of them */
  function buildRoom() {
    var q = quads(), T = 3.95, W = 8.5, N = -5, G = 21.4, B = 6, Y = -.47, E = 15.5, side = [-1, 1], strip = function (n, a, b, f) { for (var i = 0; i < n; i++) f(mix(a, b, i / n), mix(a, b, (i + 1) / n)); };
    strip(12, -W, W, function (a, b) { q.add([[a, -EYE, G], [b, -EYE, G], [b, T, G], [a, T, G]], [2, 1]); });
    strip(12, N, G, function (a, b) { q.add([[-W, T, a], [W, T, a], [W, T, b], [-W, T, b]], [1, 9.75, 0, 1]); q.add([[-W, -EYE, a], [W, -EYE, a], [W, -EYE, b], [-W, -EYE, b]], [0, 2.68, 0, 1]); side.forEach(function (s) { q.add([[s * W, -EYE, a], [s * W, -EYE, b], [s * W, T, b], [s * W, T, a]], [1, W * F / 1210]); }); });
    side.forEach(function (s) { strip(8, N, E, function (a, b) { q.add([[s * B, Y, a], [s * W, Y, a], [s * W, Y, b], [s * B, Y, b]], [1, W * F / 1210]); q.add([[s * B, -EYE, a], [s * B, -EYE, b], [s * B, Y, b], [s * B, Y, a]], [1, B * F / 1210]); }); });
    return q.done();
  }
  /* long oak lamps: a lit face below, oak sides, and thin wires */
  function buildLamps() {
    var q = quads(), oak = [.80, .665, .50, 1], end = [.70, .56, .41, 1];
    [[3.84, 1.5, 14, 2.78], [3.3, 12.6, 16.6, 2.24], [3.3, 17, 20.6, 2.04]].forEach(function (b) { [-1, 1].forEach(function (s) {
      var x = s * b[0], w = .085, h = .17, a = b[1], z = b[2], y = b[3], i = x - s * w, e = x + s * w, t = .014, n = Math.max(2, Math.round((z - a) / 3)), j;
      for (j = 0; j < n; j++) { var k = mix(a + .4, z - .4, j / (n - 1)); q.add([[x - .006, y + h, k], [x + .006, y + h, k], [x + .006, 3.95, k], [x - .006, 3.95, k]], [.5, .5, .5, .6]); }
      q.add([[i, y, a], [i, y, z], [i, y + h, z], [i, y + h, a]], oak); q.add([[i, y, a], [e, y, a], [e, y + h, a], [i, y + h, a]], end); q.add([[x - w, y, z], [x + w, y, z], [x + w, y, a], [x - w, y, a]], oak); q.add([[x - w + t, y, z], [x + w - t, y, z], [x + w - t, y, a], [x - w + t, y, a]], [1, .975, .91, 1]);
    }); });
    /* the wires of the sign */ [-1.1, 1.1].forEach(function (x) { q.add([[x - .007, 3.2, 16.99], [x + .007, 3.2, 16.99], [x + .007, 3.95, 16.99], [x - .007, 3.95, 16.99]], [.45, .47, .5, .7]); });
    return q.done();
  }
  /* a desk: a flat front with round ends and a top, the person and screens standing on it, and the far half of the end you walk past */
  function buildDesk(d) {
    var b = d.box, i, j, v = [], ix = [], us = [], n = 60, m = 44, L = b[0] + 1, R = b[0] + b[2] - 1;
    for (i = 0; i <= n; i++) us.push(i < 4 ? mix(L, d.u[0], i / 4) : i > n - 4 ? mix(d.u[1], R, (i - n + 4) / 4) : mix(d.u[0], d.u[1], (1 - Math.cos(Math.PI * (i - 4) / (n - 8))) / 2 * .5 + (i - 4) / (n - 8) * .5));
    for (j = 0; j <= m; j++) us.forEach(function (x) {
      var f = d.front(x), foot = CY + EYE * F / f, lip = CY + d.high * F / f, y = j <= 30 ? mix(b[1], lip, j / 30) : mix(lip, Math.max(foot + 6, b[1] + b[3]), (j - 30) / (m - 30)), z = Math.max(f, Math.min(d.zp, y > CY + 4 ? d.high * F / (y - CY) : 99));
      v.push((x - CX) * z / F, (CY - y) * z / F, z, 0, 0, 0, 0);
    });
    var w = us.length, grid = function (o, w, c, r) { for (j = 0; j < r - 1; j++) for (i = 0; i < c - 1; i++) { var k = o + j * w + i; ix.push(k, k + w + 1, k + 1, k, k + w, k + w + 1); } }; grid(0, w, w, m + 1);
    /* the end: from its edge in the picture, around and back */
    var RIM = [0, .03, .07, .12, .2, .32, .48, .66, .84, 1], s = d.side, o = v.length / 7, inn = s * (d.u[1] - d.u[0]) * .03;
    d.rim.forEach(function (u0, h) {
      var y = -mix(d.high + .004, 1.44, RIM[h]), z0 = d.front(u0), x0 = (u0 - CX) * z0 / F, r = Math.hypot(x0, z0), dx = x0 / r, dz = z0 / r, nx = s < 0 ? -dz : dz, nz = s < 0 ? dx : -dx, A = [];
      for (i = 0; i <= 8; i++) { var g = i / 8 * 1.5; A.push([x0 + .42 * (dx * Math.sin(g) + nx * (1 - Math.cos(g))), z0 + .42 * (dz * Math.sin(g) + nz * (1 - Math.cos(g))), i / 8]); } /* it starts a little way under the front, so no gap can open between them */ var u9 = u0 + inn * .3, z9 = d.front(u9) + .012; A.unshift([(u9 - CX) * z9 / F, z9, 0]); if (s > 0) A.reverse();
      A.forEach(function (p) { v.push(p[0] + (s < 0 ? -.004 : .004), y, p[1], u0 + inn, CY - F * y / z0, 1, .22 * p[2]); });
    }); /* the end first, so the front lies over its edge */ var n0 = ix.length; grid(o, 10, 10, RIM.length); ix = ix.slice(n0).concat(ix.slice(0, n0));
    return mesh(v, ix);
  }
  /* two guest chairs in front of every desk, out of one sheet of four: [left, top, right, bottom, height for its width] */
  var CHAIR = [[.0029, .0066, .2471, .9013, 1.088], [.2529, .0066, .4946, .9934, 1.2121], [.5029, .0066, .7407, .9934, 1.232], [.7529, .0066, .9971, .9293, 1.122]];
  function buildSeats(d) {
    var q = quads(), mid = (d.edge + d.far) / 2, z = d.sz = d.z - .55, two = d.side < 0 ? [0, 1] : [2, 3];
    two.forEach(function (c, i) { var k = CHAIR[c], w = i ^ (d.side > 0) ? .325 : .34, h = 2 * w * k[4], x = mid + (i ? .47 : -.47), y = -EYE - .012; q.add([[x - w, y, z], [x + w, y, z], [x + w, y + h, z], [x - w, y + h, z]], [[k[0], k[3]], [k[2], k[3]], [k[2], k[1]], [k[0], k[1]]]); }); return q.done();
  }
  function load(n) { return new Promise(function (ok, no) { var i = new Image(); i.decoding = "async"; i.onload = function () { (i.decode ? i.decode().catch(function () { }) : Promise.resolve()).then(function () { ok(i); }); }; i.onerror = function () { no(new Error(n + " did not load")); }; i.src = BASE + n + ".webp"; }); }
  function texture(i, wrap) {
    var t = gl.createTexture(), a = gl.getExtension("EXT_texture_filter_anisotropic"); gl.bindTexture(gl.TEXTURE_2D, t); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, i); gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap || gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap || gl.CLAMP_TO_EDGE); if (a) gl.texParameterf(gl.TEXTURE_2D, a.TEXTURE_MAX_ANISOTROPY_EXT, 8); return t;
  }
  function start3D() {
    gl = cv.getContext("webgl2", { alpha: false, antialias: true, powerPreference: "high-performance" }); if (!gl) throw new Error("no WebGL 2");
    P.room = prog(FS.room, VR); P.desk = prog(FS.desk); P.plain = prog(FS.plain); P.man = prog(FS.man); P.shade = prog(FS.shade); room = buildRoom(); lamps = buildLamps(); DESKS.forEach(function (d) { d.mesh = buildDesk(d); d.seats = buildSeats(d); });
    var y = 2.9, h = .43, q = quads(), z = 17; q.add([[-h * 3.4, y - h, z], [h * 3.4, y - h, z], [h * 3.4, y + h, z], [-h * 3.4, y + h, z]], [[0, 1], [1, 1], [1, 0], [0, 0]]); logo = q.done();
    cv.addEventListener("webglcontextlost", function (e) { e.preventDefault(); flat("the picture was lost"); });
    var big = Math.max(innerWidth, innerHeight) * Math.min(2, devicePixelRatio || 1) > 1500 && gl.getParameter(gl.MAX_TEXTURE_SIZE) >= 4096;
    return Promise.all([load(big ? "room" : "room-s"), load("city"), load("logo"), load("chairs"), load("shade")].concat(DESKS.map(function (d) { return load(d.id); }))).then(function (im) {
      tex.room = texture(im[0]); tex.city = texture(im[1], gl.MIRRORED_REPEAT); tex.logo = texture(im[2]); tex.seats = texture(im[3]); DESKS.forEach(function (d, i) { d.tex = texture(im[i + 5]); }); tex.shade = texture(im[4]);
      gl.disable(gl.DEPTH_TEST); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); ready = true; setup();
    });
  }
  var FRAMES = [479, 483.5]; [566.2, 668.9, 773.1, 895.7, 1018.6, 1131.3, 1236.3, 1340.1].forEach(function (u) { FRAMES.push(u - 3.2, u + 3.2); }); FRAMES.push(1432, 1437);

  /* ------------------------------------------------------------------ where you stand */
  var V = { w: 0, h: 0, f: 0, cx: 0, cy: 0 }, stops = [], solo = false, cam = { x: 0, y: 0, z: 0, vr: 0, vx: 0, vy: 0, vz: 0 }, far = { x: 0, y: 0 }, lean = { x: 0, y: 0 }, open = null, asking = false, picking = false, lit = null, hot = null, rise = 0, placed = false, drawn = "";
  function size() {
    var w = stage.clientWidth, h = stage.clientHeight, dpr = Math.min(2, devicePixelRatio || 1), r = w / h; if (!w || !h) return; if (w * h * dpr * dpr > 5.2e6) dpr = Math.sqrt(5.2e6 / (w * h));
    V.w = w; V.h = h; cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); solo = r < 1.15;
    /* wide windows show the picture edge to edge; tall ones use a wider lens and stand further back */
    var s = Math.max(w / 1920, h / 1084), k = ease(.7, 1.3, r); V.f = mix(.66 * h, F * s, k); V.cx = w / 2; V.cy = mix(.36 * h, CY * s - (1084 * s - h) * .4, k);
    var half = w / 2 / V.f, back = Math.max(5.75, 2.33 / (.8 * half)), g = function (d) { var by = DESKS[d.row * 2 - 1]; return { x: d.x * .97, z: Math.max(d.zp - Math.max(2.5, 1.15 / (.8 * half)), by ? by.z + 1.2 : -9) }; };
    stops = solo ? [{ x: 0, z: 4.3 - back }].concat(DESKS.map(g)) : [{ x: 0, z: 4.3 - back }, { x: 0, z: DESKS[2].zp - 4.12 }, { x: 0, z: DESKS[4].zp - 4.12 }];
    ROOT.classList.toggle("solo", solo); drawn = ""; fit();
  }
  function progress() { var r = ROOT.getBoundingClientRect(), top = parseFloat(getComputedStyle(stage).top) || 0; return clamp((top - r.top) / Math.max(1, ROOT.offsetHeight - stage.offsetHeight), 0, 1); }
  function goStop(i) { var top = parseFloat(getComputedStyle(stage).top) || 0; quiet = Date.now() + 1200; window.scrollTo({ top: Math.round(scrollY + ROOT.getBoundingClientRect().top - top + i / (stops.length - 1) * (ROOT.offsetHeight - stage.offsetHeight)), behavior: "smooth" }); }
  /* in front of a desk, off to one side so the card has room; a step further back when Marius stands beside it */
  function front(d, two) {
    var wide = !solo && V.w > 860, half = V.w / 2 / V.f, off, dist;
    if (wide) { off = (two ? .33 : .30) * V.w / V.f; dist = two ? 2.9 : 2.45; } else { dist = two ? Math.max(2.9, 1.28 / half) : Math.max(2.3, .95 / half); off = two ? .74 / dist : 0; }
    var z = d.zp - dist, by = DESKS.filter(function (q) { return q.zp < d.zp - 1; }).pop(); if (!wide && by) z = Math.max(z, by.z + 1.16);
    return { x: d.x - d.side * off * dist, z: z, w: 3.4 };
  }
  function aim() {
    if (M.walk) return follow(); if (open) return front(open, M.at === open);
    var p = progress() * (stops.length - 1), i = Math.min(stops.length - 2, Math.floor(p)), t = ease(.08, .92, p - i), a = stops[i], b = stops[i + 1], o = { x: mix(a.x, b.x, t), z: mix(a.z, b.z, t), w: 7 };
    /* walking past Marius, you step around him */
    if (M.on) { var k = 1 - ease(.7, 2.1, Math.abs(o.z - M.z)), gap = o.x - M.x, s = gap < 0 || (gap === 0 && M.x > 0) ? -1 : 1; if (k > 0 && Math.abs(gap) < .8) o.x += s * (.8 - Math.abs(gap)) * k; }
    return o;
  }
  function spring(k, to, w, dt) { var v = "v" + k, a = w * w * (to - cam[k]) - 2 * w * cam[v]; cam[v] += a * dt; cam[k] += cam[v] * dt; }
  /* between two desks you walk in the aisle, not through the furniture */
  function aisle(x, z) { var lim = 9; for (var r = 0; r < 3; r++) { var d = DESKS[r * 2], k = ease(d.z - 1.15, d.z - .35, z) * (1 - ease(d.z + .8, d.z + 1.15, z)); if (k > 0) lim = Math.min(lim, mix(3.4, .72, k)); } return clamp(x, -lim, lim); }
  /* beside a desk the camera is held to the aisle; once past it, it drifts out again instead of springing loose */
  function drift(dt) {
    var on = clamp(cam.vz * 1.25, -2, 2), wide = function (z) { return Math.abs(aisle(99, z)); }, lim = wide(cam.z), L = lim, n; for (n = 1; n < 9; n++) L = Math.min(L, wide(cam.z + on * n / 8)); /* once past a desk the way opens gently */ if (cam.w0 == null || L <= cam.L) { cam.L = L; cam.Lv = 0; } else { cam.Lv += 2.2 * dt; cam.L = L = Math.min(L, cam.L + cam.Lv * dt); }
    /* you ease up to the edge of the aisle, you do not bump into it */ var far = Math.abs(cam.x), knee = L * .5, want = far > knee ? (cam.x < 0 ? -1 : 1) * (knee + (L - knee) * (1 - Math.exp((knee - far) / (L - knee)))) : cam.x, wv = clamp((want - (cam.w0 == null ? want : cam.w0)) / Math.max(dt, .004), -3, 3); cam.w0 = want; if (Math.abs(want - cam.x) > .001) cam.held = true; if (!cam.held) { cam.s = want; cam.sv = cam.vx; return; }
    for (var i = 0; i < 2; i++) { cam.sv += (17 * (want - cam.s) - 8.25 * (cam.sv - wv)) * dt / 2; cam.s += cam.sv * dt / 2; } if (Math.abs(cam.s) > lim) { cam.s = cam.s < 0 ? -lim : lim; cam.sv = 0; } if (Math.abs(want - cam.s) < .002 && Math.abs(want - cam.x) < .001) cam.held = false;
  }
  function matrix(c, yaw) {
    var w = V.w, h = V.h, f = V.f, n = .06, z1 = 90, cs = Math.cos(yaw), sn = Math.sin(yaw), a = 2 * f / w, b = 2 * V.cx / w - 1, d = 2 * f / h, e = 1 - 2 * (V.cy - rise) / h, g = (z1 + n) / (z1 - n), i = -2 * z1 * n / (z1 - n);
    /* view: x' = cs x - sn z, z' = sn x + cs z */
    var X = [cs, 0, -sn], Z = [sn, 0, cs], t = function (r) { return -(r[0] * c.x + r[2] * c.z); }, m = [], j, tx = t(X), tz = t(Z);
    for (j = 0; j < 3; j++) m.push(a * X[j] + b * Z[j], d * (j === 1 ? 1 : 0) + e * Z[j], g * Z[j], Z[j]); m.push(a * tx + b * tz, -d * c.y + e * tz, g * tz + i, tz); return m;
  }
  function render(c, yaw) {
    var m = matrix(c, yaw), use = function (p) { gl.useProgram(p.g); gl.uniformMatrix4fv(p.u("m"), false, m); }, bind = function (t, n) { gl.activeTexture(gl.TEXTURE0 + (n || 0)); gl.bindTexture(gl.TEXTURE_2D, t); };
    gl.viewport(0, 0, cv.width, cv.height); gl.clearColor(.86, .85, .84, 1); gl.clear(gl.COLOR_BUFFER_BIT);
    use(P.room); bind(tex.shade, 3); bind(tex.city, 1); bind(tex.room, 0); gl.uniform1i(P.room.u("h"), 3); gl.uniform1i(P.room.u("t"), 0); gl.uniform1i(P.room.u("c"), 1); gl.uniform3f(P.room.u("cam"), c.x, c.y, c.z); gl.uniform2fv(P.room.u("f"), FRAMES); draw(room);
    use(P.plain); gl.uniform1i(P.plain.u("t"), 0); gl.uniform1f(P.plain.u("pict"), 1); bind(tex.logo); draw(logo); gl.uniform1f(P.plain.u("pict"), 0); draw(lamps);
    gl.frontFace(gl.CCW); var him = M.on && M.a > .01 && M.z - c.z > .25; if (him) under(use);
    var seats = function (d) { var gap = d.sz - c.z; if (gap < .4) return; use(P.plain); gl.uniform1i(P.plain.u("t"), 0); gl.uniform1f(P.plain.u("pict"), 1); bind(tex.seats); draw(d.seats); };
    for (var i = 5; i >= 0; i--) {
      var d = DESKS[i]; if (him && M.z > d.zp) { person(use); him = false; }
      if (d.zp - c.z >= (open && d.row < open.row ? 1.2 : .35)) { use(P.desk); gl.enable(gl.CULL_FACE); gl.uniform1i(P.desk.u("t"), 0); bind(d.tex); gl.uniform4fv(P.desk.u("box"), d.box); draw(d.mesh); gl.disable(gl.CULL_FACE); }
      if (him && M.z > d.sz) { person(use); him = false; } if (!(open && d.row < open.row)) seats(d);
    }
    if (him) person(use);
  }
  function project(c, yaw, x, y, z) { var X = x - c.x, Z = z - c.z, cs = Math.cos(yaw), sn = Math.sin(yaw), px = cs * X - sn * Z, pz = sn * X + cs * Z; return [V.cx + V.f * px / pz, V.cy - rise - V.f * (y - c.y) / pz, pz]; }
  function labels(c, yaw) {
    var here = Math.round(progress() * (stops.length - 1)) - 1, hx = M.on && M.z > c.z + 1 ? project(c, yaw, M.x, 0, M.z) : null, room_ = hx ? V.f * .37 / hx[2] : 0;
    DESKS.forEach(function (d, n) {
      var q = project(c, yaw, d.x, d.y, d.zp), L = d.label, dist = q[2], on = !open && !asking && dist > 1.25 ? ease(1.25, 1.8, dist) : 0; if (!d.lw) { d.lw = L.offsetWidth; d.lh = L.offsetHeight; }
      if (M.walk) on = d === lit ? on : 0; else if (solo && d !== lit && n !== here) on = 0; var hw = d.lw * clamp(4.6 / dist, solo ? .8 : .72, 1) / 2 + 8; on *= ease(0, hw * .7, Math.min(q[0], V.w - q[0]) + hw * .4); d.on = d.on == null ? on : d.on + (on - d.on) * .22; if (Math.abs(on - d.on) < .01) d.on = on; else drawn = ""; on = d.on;
      /* the further desks carry their signs a little higher, so none of them overlap */
      var unit = Math.min(1.1, V.h / 800), s = clamp(4.6 / dist, solo ? .8 : .72, 1), away = ease(5.2, 8, dist), up = solo ? 0 : 66 * unit * (ease(6.4, 8.6, dist) + ease(9.8, 12, dist)), half = d.lw * s / 2 + 8, x = clamp(q[0] + d.side * 22 * away, half, V.w - half);
      /* and none of them covers Marius */
      if (hx && hx[2] < dist) x = d.side < 0 ? Math.max(half, Math.min(x, hx[0] - room_ - half)) : Math.min(V.w - half, Math.max(x, hx[0] + room_ + half));
      /* on a narrow screen there may be no room beside him: then the sign makes way for his face */
      var gap = 99; if (hx && hx[2] < dist && q[1] - 12 * s - up > project(c, yaw, M.x, 1.84 - EYE, M.z)[1]) gap = (x - hx[0]) * d.side - half + 8 - V.f * .17 / hx[2]; var clear = ease(-16, 0, gap); d.clear = d.clear == null ? clear : d.clear + (clear - d.clear) * .22; if (Math.abs(clear - d.clear) < .01) d.clear = clear; else drawn = ""; on *= d.clear;
      /* an open sign grows downwards, as far as there is room above the head */ if (d === hot || d.grown) { d.grown = Math.max(0, L.offsetHeight - d.lh) * s; if (d.grown < 1) d.grown = 0; else if (d !== hot) drawn = ''; }
      var low = Math.min(up, d.grown || 0); up -= low; L.style.opacity = on.toFixed(3); L.style.visibility = on > .02 ? "visible" : "hidden"; L.classList.toggle("lit", d === lit); L.classList.toggle("hot", d === hot && !M.walk); L.style.setProperty("--ry", clamp((V.w / 2 - x) / V.w * 26 + lean.x * 7, -18, 18).toFixed(1) + "deg"); L.style.setProperty("--rx", (lean.y * -6).toFixed(1) + "deg"); L.style.setProperty("--stem", (up / s + 12).toFixed(1) + "px"); L.style.setProperty("--tip", (clamp(q[0] - x, -half + 26, half - 26) / s).toFixed(1) + "px");
      L.style.transform = "translate3d(" + x.toFixed(1) + "px," + (q[1] - 12 * s - up).toFixed(1) + "px,0) translate(-50%,-100%) scale(" + s.toFixed(3) + ")"; d.at = [q, on];
    });
  }
  var last = 0, seen = true;
  function tick(ms) {
    if (dead) return; requestAnimationFrame(tick); var dt = Math.min(.05, (ms - last) / 1000 || .016); last = ms;
    var r = ROOT.getBoundingClientRect(), on = r.bottom > 0 && r.top < innerHeight && !document.hidden; if (on !== seen) { seen = on; awake(on); } if (!on || !ready) return;
    if (stage.clientWidth !== V.w || stage.clientHeight !== V.h) { size(); placed = false; }
    var moved = live(dt), a = aim(); if (!placed) { cam.x = a.x; cam.z = a.z; cam.vx = cam.vz = 0; cam.s = aisle(cam.x, cam.z); cam.w0 = null; cam.sv = 0; cam.held = false; placed = true; }
    for (var i = 0; i < 2; i++) { spring("x", a.x, a.w, dt / 2); spring("z", a.z, a.w, dt / 2); } drift(dt); var k = 1 - Math.exp(-dt * 3.5); lean.x += (far.x - lean.x) * k; lean.y += (far.y - lean.y) * k;
    var lift = solo && open && !M.walk ? .13 * V.h : 0; for (i = 0; i < 2; i++) { cam.vr += (30 * (lift - rise) - 11 * cam.vr) * dt / 2; rise += cam.vr * dt / 2; } if (Math.abs(lift - rise) < .3 && Math.abs(cam.vr) < 4) { rise = lift; cam.vr = 0; }
    var c = { x: cam.s + lean.x * .2, y: lean.y * -.07, z: cam.z }, yaw = lean.x * .012, key = [c.x.toFixed(4), c.y.toFixed(4), c.z.toFixed(4), !!open, asking, picking, lit && lit.id, hot && hot.id, rise.toFixed(1), V.w, V.h].join(); if (key === drawn && !moved) return; drawn = key;
    render(c, yaw); labels(c, yaw); if (!ROOT.classList.contains("live")) ROOT.classList.add("live");
    var p = progress(), n = Math.round(p * (stops.length - 1)); ROOT.classList.toggle("moved", p > .1); ROOT.classList.toggle("end", n === stops.length - 1);
    var t = n === stops.length - 1 ? "Choose a desk, or start a new request" : p > .04 ? "Keep scrolling to walk forward" : "Or scroll forward and choose a desk"; if (hintT.textContent !== t) hintT.textContent = t;
  }

  /* ------------------------------------------------------------------ going up to a desk */
  var quiet = 0, y0 = 0, back = null;
  function visit(d) { if (dead || M.walk) return; if (asking) closePanel(); hush(); if (open) open.card.hidden = true; open = d; y0 = scrollY; back = d.label; quiet = Math.max(quiet, Date.now() + 900); d.card.hidden = false; void d.card.offsetWidth; d.card.classList.add("on"); ROOT.classList.add("at-desk"); ROOT.classList.toggle("left", d.side > 0); d.card.querySelector("h2").focus({ preventScroll: true }); }
  function leave(keep) { if (!open) return; var d = open; open = null; d.card.classList.remove("on"); d.card.hidden = true; ROOT.classList.remove("at-desk"); if (!keep && back) back.focus({ preventScroll: true }); }
  addEventListener("scroll", function () { if (dead || Date.now() < quiet || Math.abs(scrollY - y0) < 50) return; if (M.walk) skip(); else if (open && !asking) leave(true); }, { passive: true });
  /* which desk is under the pointer: the desk itself, or the person behind it */
  function hit(x, y) { var c = { x: cam.s, y: 0, z: cam.z }; for (var i = 0; i < 6; i++) { var d = DESKS[i]; if (d.z - c.z < .5) continue; var a = project(c, 0, d.edge, -EYE, d.z), b = project(c, 0, d.far, -d.high, d.z), h = project(c, 0, d.x, d.y, d.zp); if (y < a[1] && (y > b[1] ? x > Math.min(a[0], b[0]) && x < Math.max(a[0], b[0]) : y > h[1] && Math.abs(x - h[0]) < V.f * .46 / h[2])) return d; } return null; }

  /* ------------------------------------------------------------------ Marius: he comes up, introduces the team, and walks you over
     Two players take turns, so the next film is always ready before the last one ends. His films share one frame
     (640 x 1024 points, 530 to the metre, soles at 1000), so he keeps his size and his footing from one to the next. */
  var CLIP = {"in":{"len":8.292,"z":[2.823,2.647,2.379,2.065,1.765,1.472,1.196,0.955,0.721,0.513,0.359,0.238,0.139,0.074,0.039,0.021,0.014,0.01,0.002,0.0],"ft":[-11,17,26,26,-11,19,25,21,-11,21,23,16,-11,23,18,14,-12,26,15,11,-13,28,15,8,-15,31,14,9,-19,34,13,12,-24,30,12,15,-27,21,11,19,-26,15,10,22,-19,14,10,25,-16,12,11,28,-16,9,11,31,-15,8,13,34,-14,11,17,37,-13,15,23,32,-12,18,26,22,-11,21,26,15,-11,24,21,13,-12,27,18,11,-13,30,18,7,-14,33,16,6,-17,35,15,8,-23,34,14,11,-28,25,13,14,-31,16,13,17,-29,11,13,19,-25,10,13,21,-25,7,15,23,-25,1,16,24,-23,0,18,25,-22,1,20,26,-20,2,25,26,-19,3,30,22,-18,4,33,14,-19,5,36,7,-19,6,36,4,-21,6,34,1,-23,7,32,0,-24,7,30,0,-26,7,28,0,-29,6,27,0,-34,5,26,0,-35,2,25,0,-35,1,26,0,-34,0,27,0,-33,0,28,0,-31,0,30,0,-30,0,32,0,-29,0,36,0,-29,0,38,0,-30,0,37,0,-31,0,36,0,-32,0,35,0,-33,0,34,0,-33,0,34,0,-34,1,34,0,-34,1,34,0,-34,1,34,0,-34,1,34,0,-34,0,34,0,-34,0,34,0,-34,0,34,0,-34,0,34,0,-34,0,34,0,-34,0,34,0,-34,0,34,0,-34,0,34,0,-34,0,34,0,-34,0,34,0,-34,0,34,0,-34,0,34,0,-34,0,34,0,-34,0,34,0,-34,0,34,0,-34,0,34,0,-34,0,34,0,-34,0,34,0,-34,0,34,0,-34,0,34,0,-34,0,34,0,-34,0,34,0,-34,0,34,0,-34,0,34,0,-34,0,34,0,-34,0,34,0,-34,0,34,0,-34,0,34,0,-34,0,34,0,-34,0,34,0,-34,0,34,0,-34,0,34,0,-34,0,34,0,-34,0,34,0,-34,0,34,0,-34,0,34,0,-34,0,34,0,-34,0,34,0,-34,0,34,0,-34,0,34,0]},"here":{"len":7.635,"pre":0.37,"front":1.859,"stop":1.009,"ft":[-22,17,12,6,-18,19,12,5,-13,20,13,2,-11,16,16,2,-11,13,19,5,-10,12,24,12,-9,12,27,21,-8,12,25,23,-9,11,10,15,-11,8,3,8,-13,5,3,5,-18,6,6,6,-15,5,9,6,-13,9,8,4,-22,18,8,3,-24,17,7,2,-27,16,7,1,-33,12,8,1,-33,7,9,0,-31,6,11,0,-28,6,14,0,-26,6,22,0,-26,4,34,1,-27,2,39,0,-30,2,38,0,-32,2,36,0,-34,2,34,0,-36,2,32,0,-36,1,32,0,-36,1,33,0,-35,1,33,0,-35,1,34,0,-35,1,34,0,-35,1,34,0,-35,1,34,0,-35,1,34,0,-35,1,34,0,-35,1,34,0,-35,1,34,0,-35,1,34,0,-35,1,34,0,-35,1,34,0,-35,1,34,0,-35,1,34,0,-35,1,34,0,-35,1,34,0,-35,1,34,0,-35,1,34,0,-35,1,34,0,-35,1,34,0,-35,1,34,0,-35,1,34,0,-35,1,34,0,-35,1,34,0,-35,1,34,0,-35,1,34,0,-35,1,34,0,-35,1,34,0,-35,1,34,0,-35,1,34,0,-35,1,34,0,-35,1,34,0,-35,1,34,0,-35,1,34,0,-35,1,34,0,-35,1,34,0,-35,1,34,0,-35,1,34,0,-35,1,34,0,-35,1,34,0,-35,1,34,0,-35,1,34,0,-35,1,34,0,-35,1,34,0,-35,1,34,0,-35,1,34,0,-35,1,34,0,-35,1,34,0,-35,1,34,0,-35,1,34,0,-35,1,34,0,-35,1,34,0,-35,1,34,0,-35,1,34,0,-35,1,34,0,-35,1,34,0,-35,1,34,0,-35,1,34,0,-35,1,33,0,-36,1,33,0,-36,1,32,0,-37,1,32,0,-37,1,32,0]},"line-sales":{"len":1.955,"ft":[-35,0,33,0]},"idle":{"len":6.0,"ft":[-34,0,34,0]},"line-ci":{"len":1.423,"ft":[-35,0,33,0]},"line-lease":{"len":2.147,"ft":[-35,0,33,0]},"talk":{"len":14.199,"at":[0.16,2.44,3.12,4.54,6.51,7.73,8.81,9.93,11.41,12.89,13.29],"ft":[-33,1,35,0]},"line-research":{"len":2.057,"ft":[-35,0,33,0]},"lead":{"len":12.046,"swap":[2.483,3.471,4.458,5.446,6.434,7.421,8.409,9.397,10.384,11.372],"go":1.619,"ft":[-36,0,30,0,-37,0,29,0,-39,0,28,0,-40,0,26,0,-41,0,25,0,-43,1,24,0,-46,4,24,0,-40,8,24,1,-31,10,25,1,-29,10,26,2,-27,10,28,2,-25,11,27,2,-22,10,18,1,-12,2,11,0,-18,1,10,0,-21,2,8,0,-20,2,8,0,-19,2,10,1,-17,3,11,1,-18,3,11,1,-18,2,11,1,-20,2,10,0,-24,0,7,3,-31,0,15,4,-31,0,16,0,-28,3,16,0,-22,9,17,0,-15,12,17,0,-12,9,19,0,-11,7,22,0,-10,5,25,7,-9,2,24,14,-10,0,19,19,-12,-1,15,23,-14,0,14,20,-17,3,14,17,-21,12,13,14,-22,19,13,10,-18,21,13,6,-13,23,14,3,-10,19,16,3,-10,15,19,6,-9,11,22,13,-9,8,23,20,-9,4,19,21,-10,1,14,23,-12,2,13,19,-15,4,14,16,-20,11,13,12,-22,17,12,8,-18,19,12,5,-13,20,13,2,-11,16,15,2,-11,13,19,4,-10,9,23,12,-9,6,23,18,-9,3,18,19,-9,1,13,19,-12,2,12,15,-15,4,13,13,-20,10,12,10,-22,16,12,7,-18,19,12,4,-13,19,13,2,-11,15,16,2,-11,12,19,5,-10,9,23,13,-9,6,22,18,-9,3,17,19,-10,1,12,19,-12,2,12,15,-15,4,13,12,-21,12,12,9,-22,17,12,7,-17,20,12,4,-12,19,14,2,-11,15,16,3,-11,12,20,6,-10,8,23,14,-9,5,22,18,-9,2,17,20,-10,1,12,18,-12,2,13,15,-16,5,13,12,-22,13,12,9,-21,17,12,6,-16,20,12,3,-12,18,14,2,-11,14,17,3,-11,11,21,7,-9,8,23,15,-9,5,21,18,-9,2,16,20,-10,1,12,17,-13,2,13,14,-17,6,13,12,-22,14,12,8,-21,17,12,6,-15,20,13,3,-11,18,14,2,-11,14,17,3,-11,11,21,8,-9,7,23,16,-9,4,21,18,-9,2,15,20,-11,1,12,16,-13,2,13,14,-18,7,13,11,-22,15,12,8,-20,18,12,5,-14,20,13,3,-11,17,15,2,-11,13,18,3,-10,10,22,10,-9,7,23,17,-9,4,20,18,-9,1,14,20,-11,1,12,16,-14,3,13,14,-19,8,13,11,-22,15,12,8,-19,18,12,5,-14,20,13,2,-11,16,15,2,-11,13,18,4,-10,10,22,11,-9,6,23,18,-9,3,19,19,-9,1,13,20,-11,1,12,15,-14,3,13,13,-20,10,12,10,-22,16,12,7,-18,19,12,5,-13,20,13,2,-11,16,16,2,-11,13,19,5,-10,9,23,12,-9,6,23,18,-9,3,18,19,-10,1,13,19,-12,2,12,15,-15,4,13,13,-20,11,12,10,-24,16,12,7,-24,16,12,7]},"line-uw":{"len":1.329,"ft":[-35,0,33,0]},"herer":{"len":7.278,"pre":0.37,"front":2.187,"stop":1.401,"ft":[-22,17,12,6,-18,19,12,5,-13,20,13,2,-11,16,16,2,-11,13,19,5,-10,12,23,14,-9,11,23,22,-9,10,21,28,-9,9,18,37,-12,7,16,37,-16,9,17,32,-20,15,16,28,-26,23,16,24,-29,26,15,19,-25,25,16,14,-18,25,17,10,-11,21,18,6,1,8,22,4,0,4,27,4,-6,3,21,3,-9,2,13,4,-18,2,20,14,-23,1,23,15,-22,1,25,15,-20,0,26,14,-20,0,28,14,-20,0,33,13,-22,0,39,9,-24,0,42,3,-27,0,40,1,-31,0,36,0,-34,0,32,0,-35,0,31,0,-36,0,30,0,-38,1,30,0,-37,0,30,0,-36,0,31,0,-36,0,32,0,-35,0,33,0,-35,0,33,0,-35,0,33,0,-35,0,33,0,-35,0,33,0,-35,0,33,0,-35,0,33,0,-35,0,33,0,-35,0,33,0,-35,0,33,0,-35,0,33,0,-35,0,33,0,-35,0,33,0,-35,0,33,0,-35,0,33,0,-35,0,33,0,-35,0,33,0,-35,0,33,0,-35,0,33,0,-35,0,33,0,-35,0,33,0,-35,0,33,0,-35,0,33,0,-35,0,33,0,-35,0,33,0,-35,0,33,0,-35,0,33,0,-35,0,33,0,-35,0,33,0,-34,0,34,0,-34,0,34,0,-34,0,34,0,-34,0,34,0,-34,0,34,0,-34,0,34,0,-34,0,34,0,-34,0,33,0,-35,0,33,0,-35,0,33,0,-35,0,33,0,-35,0,33,0,-35,0,33,0,-35,0,33,0,-35,0,33,0,-35,0,33,0,-35,0,33,0,-35,0,33,0,-36,0,32,0,-37,0,31,0,-37,0,31,0]},"line-cre":{"len":2.355,"ft":[-35,0,33,0]}};
  var SAYS = [["Welcome to Agentic Capital Markets."], ["I\u2019m Marius, and this is my team."], ["Graham\u2019s on real estate finance.", "cre"], ["Andre, C&I.", "ci"], ["Claire, sales.", "sales"], ["Rohan, leasing.", "lease"], ["Elena, research.", "research"], ["Victor runs the numbers.", "uw"], ["So, what are you looking to do?"]],
    WHEN = [0, 1, 3, 4, 5, 6, 7, 8, 9].map(function (i) { return CLIP.talk.at[i]; }), ASK = "I\u2019m Marius, and this is my team. What are you looking to do?";
  var GO = { cre: "Real estate finance. That\u2019s Graham. Follow me.", ci: "C&I. That\u2019s Andre.", sales: "Investment sales. That\u2019s Claire. Come with me.", lease: "Leasing. That\u2019s Rohan. Walk with me.", research: "Research. That\u2019s Elena. Follow me.", uw: "Underwriting. That\u2019s Victor." };
  var M = { on: false, x: 0, z: 3, to: 3, a: 0, want: 0, clip: "", t: 0, mix: 1, fade: .2, walk: null, at: null, home: true, said: false, ok: true, dist: 4 }, P2 = [], now = 0, turn = 0, films = {}, body = null, ground = null;
  var foot = $(".fl-foot"), says = $("#mqSays"), hear = $("#mqHear"), skipB = $("#flSkip");
  function film(n) { return films[n] || (films[n] = fetch(BASE + "m-" + n + ".mp4").then(function (r) { if (!r.ok) throw new Error(n); return r.blob(); }).then(function (b) { return URL.createObjectURL(b.type ? b : new Blob([b], { type: "video/mp4" })); }).catch(function (e) { delete films[n]; throw e; })); }
  function setup() {
    var h = 1024 / 530, w = 640 / 530 / 2, y0_ = -EYE - 24 / 530, q = quads(); q.add([[-w, y0_, 0], [w, y0_, 0], [w, y0_ + h, 0], [-w, y0_ + h, 0]], [[0, 1], [1, 1], [1, 0], [0, 0]]); body = q.done();
    q = quads(); q.add([[-w, -EYE, 0], [w, -EYE, 0], [w, -EYE - 1, 0], [-w, -EYE - 1, 0]], [[0, .9766, 0], [1, .9766, 0], [1, .459, 1], [0, .459, 1]]); M.glow = q.done();
    q = quads(); q.add([[-1, -EYE, -.75], [1, -EYE, -.75], [1, -EYE, .75], [-1, -EYE, .75]], [[-1, -.75], [1, -.75], [1, .75], [-1, .75]]); ground = q.done();
    [0, 1].forEach(function () {
      var v = document.createElement("video"), t = gl.createTexture(); v.muted = true; v.defaultMuted = true; v.playsInline = true; v.setAttribute("playsinline", ""); v.setAttribute("muted", ""); v.preload = "auto"; v.setAttribute("aria-hidden", "true"); v.tabIndex = -1; v.className = "fl-deck"; stage.appendChild(v);
      gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4)); [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_MIN_FILTER, gl.LINEAR]].forEach(function (p) { gl.texParameteri(gl.TEXTURE_2D, p[0], p[1]); });
      var k = { v: v, tx: t, name: "", p: null, seen: -1, fresh: false }; P2.push(k);
      if (v.requestVideoFrameCallback) { var f = function () { k.fresh = true; v.requestVideoFrameCallback(f); }; v.requestVideoFrameCallback(f); }
    });
    size(); come(true);
  }
  /* put a film in the free player */
  function cue(n) {
    var k = P2[1 - now], v = k.v; if (k.name === n && k.p && !k.used) return k.p; k.name = n; k.used = false; v.pause();
    return k.p = film(n).then(function (u) { if (k.name !== n) throw 0; return new Promise(function (ok, no) { v.oncanplay = function () { v.oncanplay = v.onerror = null; ok(k); }; v.onerror = function () { if (/^blob:/.test(v.src)) { v.src = BASE + "m-" + n + ".mp4"; v.load(); return; } v.oncanplay = v.onerror = null; k.name = ""; no(new Error("film " + n)); }; v.loop = n === "idle"; v.src = u; v.load(); }); });
  }
  /* and let it take over */
  function play(n, fade) {
    var me = ++turn; return cue(n).then(function (k) { if (me !== turn) throw 0; k.used = true; return k.v.play().then(function () { return k; }); }).then(function (k) {
      if (me !== turn) throw 0; grab(k, true); if (fade && M.on) { try { join(P2[now].v.readyState > 1 ? P2[now].v : k.v, k.v); } catch (e) { fade = Math.min(fade, .1); } } else fade = 0; now = P2.indexOf(k); M.clip = n; M.t = k.v.currentTime; M.mix = 0; M.fade = fade; if (!fade) M.mix = 1; return k;
    });
  }
  function grab(k, must) {
    var v = k.v; if (v.readyState < 2) return false; if (!must && (v.requestVideoFrameCallback ? !k.fresh : v.currentTime === k.seen)) return false; k.fresh = false; k.seen = v.currentTime;
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, k.tx); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, v); gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); return true;
  }
  /* where his outline is, row by row, in both films at the moment one takes over from the other */
  var RW = 64, small = document.createElement("canvas"), pen = null, shape = null, seam = [0, 0];
  function outline(v) {
    if (!pen) { small.width = 160; small.height = 256; pen = small.getContext("2d", { willReadFrequently: true }); }
    pen.drawImage(v, v.videoWidth / 2, 0, v.videoWidth / 2, v.videoHeight, 0, 0, 160, 256); var d = pen.getImageData(0, 0, 160, 256).data, g = function (x, y) { return d[(y * 160 + x) * 4 + 1]; }, rows = [], top = -1, x, y, i;
    for (y = 0; y < 256; y++) { for (x = 1; x < 160 && g(x, y) < 128; x++); if (x > 158) { rows.push(null); continue; } if (top < 0) top = y; var l = x - (g(x, y) - 128) / Math.max(1, g(x, y) - g(x - 1, y)); for (x = 158; x > 0 && g(x, y) < 128; x--); rows.push([l / 160, (x + 1 + (g(x, y) - 128) / Math.max(1, g(x, y) - g(x + 1, y))) / 160]); }
    var out = []; for (i = 0; i < RW; i++) { y = Math.round(top + (i + .5) / RW * (250 - top)); while (y > top && !rows[y]) y--; out.push(rows[y] || [.4, .6]); } return { top: top / 256, rows: out };
  }
  function even(a, n, f) { return a.map(function (_, i) { var s = []; for (var j = -n; j <= n; j++) s.push(a[clamp(i + j, 0, a.length - 1)]); return f(s); }); }
  function middle(s) { return s.sort(function (a, b) { return a - b; })[s.length >> 1]; } function mean(s) { return s.reduce(function (a, b) { return a + b; }) / s.length; }
  function join(a, b) {
    var A = outline(a), B = outline(b), col = function (R, i) { return even(even(R.rows.map(function (r) { return r[i]; }), 3, middle), 2, mean); }, al = col(A, 0), ar = col(A, 1), bl = col(B, 0), br = col(B, 1), px = new Float32Array(RW * 4), lim = .06;
    for (var i = 0; i < RW; i++) { px[i * 4] = al[i]; px[i * 4 + 1] = ar[i]; px[i * 4 + 2] = clamp(bl[i] - al[i], -lim, lim); px[i * 4 + 3] = clamp(br[i] - ar[i], -lim, lim); }
    if (!shape) shape = gl.createTexture(); gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, shape); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, RW, 1, 0, gl.RGBA, gl.FLOAT, px);
    [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_MIN_FILTER, gl.LINEAR]].forEach(function (p) { gl.texParameteri(gl.TEXTURE_2D, p[0], p[1]); }); seam = [A.top, Math.abs(B.top - A.top) < .04 ? B.top : A.top]; gl.activeTexture(gl.TEXTURE0);
  }
  /* where his shoes are in the film right now; the shadow on the floor goes with them */
  var feet = null, feet0 = null, feetOf = "", LOW = [-.17, 0, .17, 0];
  function shoes(c) {
    var f = CLIP[M.clip] && CLIP[M.clip].ft, r = LOW; if (f) { var n = f.length / 4, u = clamp(M.t * 12, 0, n - 1), i = Math.floor(u), j = Math.min(n - 1, i + 1), q = u - i; r = [0, 1, 2, 3].map(function (k) { return (f[i * 4 + k] * (1 - q) + f[j * 4 + k] * q) / 200; }); }
    if (feetOf !== M.clip) { feet0 = feet; feetOf = M.clip; } feet = feet0 && M.mix < 1 ? r.map(function (v, k) { return feet0[k] + (v - feet0[k]) * M.mix; }) : r;
    var d = Math.max(1, M.z - c), away = function (h) { h = clamp(h, -.03, .14); return d * h / (EYE - h) + .05; }, on = function (h) { return 1 - .65 * clamp((h - .05) / .14, 0, 1); };
    return { at: [feet[0], away(feet[1]), feet[2], away(feet[3])], l: on(feet[1]), r: on(feet[3]) };
  }
  function man(p, use, y) { use(p); gl.uniform4f(p.u("mx"), M.mix, M.a, y || 0, 0); gl.uniform2f(p.u("at"), M.x, M.z); }
  function under(use) { man(P.shade, use, 1); var s = shoes(cam.z); gl.uniform4f(P.shade.u("mx"), s.l, M.a, 1, s.r); gl.uniform4f(P.shade.u("ft"), s.at[0], s.at[1], s.at[2], s.at[3]); draw(ground); pair(P.man); man(P.man, use, .11); draw(M.glow); }
  function pair(p) { if (shape) { gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, shape); } gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, P2[now].tx); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, P2[1 - now].tx); gl.useProgram(p.g); gl.uniform1i(p.u("t"), 0); gl.uniform1i(p.u("c"), 1); gl.uniform1i(p.u("w"), 2); gl.uniform2f(p.u("hd"), seam[0], seam[1]); }
  function person(use) { pair(P.man); man(P.man, use, 0); draw(body); }

  /* how far off he stands: far enough that his shoes clear the choices below him, or on a phone that he stands well behind them */
  function fit() { var was = picking; ROOT.classList.add("picking"); var free = foot.offsetTop + (solo ? 0 : 44) - V.cy; ROOT.classList.toggle("picking", was); M.dist = clamp(V.f * (solo ? EYE - .62 : EYE + .06) / Math.max(60, free), solo ? 2.4 : 3.2, solo ? 4 : 5); if (M.home && M.on && !M.walk && !M.at) { M.to = stops[0].z + M.dist; if (M.clip !== "in") M.z = M.to; } }
  function caption(t) { if (says.textContent === t) return; says.textContent = t; if (!calm && says.animate) says.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 220, easing: "ease-out" }); }
  function fail(e) { if (e && window.console) console.info("floor: Marius waits (" + (e.message || e) + ")"); }

  /* he walks up to you, wherever you are on the floor */
  function come(first) {
    if (dead || M.walk) return; hush(); if (open) { asking ? closePanel() : leave(true); } M.at = null; M.home = !!first || solo || progress() < .04; if (M.home && progress() > .04) goStop(0); caption(ASK); picking = true; var z = (M.home ? stops[0].z : cam.z) + M.dist;
    if (M.on && Math.abs(M.z - z) < .5 && Math.abs(M.x) < .2) { M.want = 1; if (first && !M.said) talk(true); return; }
    M.want = 0; var step = function () {
      M.to = z; M.x = 0; play("in", 0).then(function (k) { k.v.playbackRate = 1.2; M.mix = 1; M.on = true; M.z = z + CLIP["in"].z[0]; M.want = 1; cue("idle").catch(fail); film(M.said ? "lead" : "talk").catch(fail); }).catch(function (e) { M.want = 0; if (e) { M.ok = false; fail(e); } });
    };
    if (M.on && M.a > .05) setTimeout(step, 240); else step();
  }
  function stand(fade) { return play("idle", fade == null ? .25 : fade).then(function (k) { k.v.playbackRate = 1; }).catch(function (e) { if (e) fail(e); }); }
  /* the introduction: with his voice once the browser allows sound, with captions either way */
  function talk(quietly) {
    if (dead || M.walk || !M.on) return; M.said = true; var v = quietly && !allowed() ? null : speech("talk"); if (v && !sound) setSound(true);
    play("talk", .18).then(function (k) { k.v.playbackRate = 1; M.voice = v; if (v) say("talk", k.v); ROOT.classList.add("talking"); ROOT.classList.toggle("silent", !v); ["lead", "here", "herer"].reduce(function (p, n) { return p.then(function () { return film(n); }); }, Promise.resolve()).then(function () { DESKS.forEach(function (d) { film("line-" + d.id).catch(fail); }); }).catch(fail); }).catch(function (e) { if (e) { fail(e); stand(); } });
  }
  function hush() { shut(); if (ROOT.classList.contains("talking")) { ROOT.classList.remove("talking", "silent"); if (!M.walk) { lit = null; caption(ASK); } } if (M.clip === "talk" && !M.walk) stand(); }

  /* you picked: he answers, turns, and leads the way */
  function guide(d) {
    if (dead) { openPanel(d.id); return; } if (M.walk) return; if (open) leave(true); if (asking) closePanel(); back = null; picking = false; lit = d; caption(GO[d.id]); ROOT.classList.remove("talking", "silent"); shut();
    var x1 = d.edge - d.side * .42, z1 = d.zp + .25, z0 = M.on ? M.to : 0, D = z1 - z0, end = d.side < 0 ? "here" : "herer", me = M.walk = { d: d, x0: M.x, x1: x1, z0: z0, D: D, end: end, at: cam.z, ax: cam.x, clock: 0, part: "wait", s: 0, since: performance.now() };
    ROOT.classList.add("walking"); quiet = Date.now() + 900; var voice = speech("line-" + d.id);
    if (!M.ok || !M.on || D < 1) { skip(); return; }
    /* the page moves along with you, so scrolling carries on from that desk */
    var L = CLIP.lead, E = CLIP[end], T = L.swap.map(function (t) { return t - L.go - .25 + (E.stop - E.pre) * .5; }), best = 0; T.forEach(function (t, i) { if (Math.abs(Math.log(D / t / 1.62)) < Math.abs(Math.log(D / T[best] / 1.62))) best = i; }); me.swap = L.swap[best]; me.same = best > 1; me.v = D / T[best]; me.hold = me.v * (me.swap - L.go - .25);
    setTimeout(function () { if (M.walk === me && me.part === "wait") skip(); }, 4500);
    Promise.all([film("line-" + d.id), film("lead"), film(end)]).then(function () { if (M.walk !== me) throw 0; if (M.clip === "in") return new Promise(function (ok) { (function w() { M.walk !== me ? 0 : M.t > 3.5 || M.clip !== "in" ? ok() : setTimeout(w, 60); })(); }); })
      .then(function () { return play("line-" + d.id, .18); }).then(function (k) { k.v.playbackRate = 1; me.part = "line"; say("line-" + d.id, k.v); return new Promise(function (ok) { setTimeout(ok, 220); }); }).then(function () { if (M.walk !== me) throw 0; return cue("lead"); }).catch(function (e) { if (M.walk === me && me.part !== "gone") { if (e) fail(e); skip(); } });
  }
  function shift(d) { var top = parseFloat(getComputedStyle(stage).top) || 0, i = solo ? DESKS.indexOf(d) + 1 : d.row; quiet = Date.now() + 500; window.scrollTo({ top: Math.round(scrollY + ROOT.getBoundingClientRect().top - top + i / (stops.length - 1) * (ROOT.offsetHeight - stage.offsetHeight)), behavior: "instant" }); y0 = scrollY; }
  /* where he is on the way, from the clock of the film that is playing */
  function along(w) {
    if (w.part === "lead" || w.part === "swap") { var u = M.t - CLIP.lead.go; return u <= 0 ? 0 : w.v * (u < .5 ? .5 * (Math.pow(u / .5, 3) - Math.pow(u / .5, 4) / 2) : u - .25); }
    if (w.part === "end") { var E = CLIP[w.end], r = clamp((M.t - E.pre) / (E.stop - E.pre), 0, 1); if (M.t < E.pre) return w.hold - w.v * (E.pre - M.t); return w.hold + (w.D - w.hold) * 2 * (r - r * r * r + r * r * r * r / 2); } return 0;
  }
  /* the film of his last steps opens with the same steps he is taking now: it runs unseen until the two are in step, and then takes over on the same picture */
  function step(w) {
    var q = w.deck, E = CLIP[w.end], h = q.v.currentTime, off = M.t - (w.swap - E.pre) - h, near = Math.abs(off) < .017; if (h < .04 || q.v.readyState < 2) return;
    if (!near && h < E.pre - .1) { q.v.playbackRate = clamp(1 + off * 6, .5, 2); return; }
    var old = P2[now], fade = near && w.same ? 0 : .12; if (!grab(q, true)) return; if (fade) try { join(old.v, q.v); } catch (e) { fade = .06; }
    turn++; q.v.playbackRate = 1; now = P2.indexOf(q); M.clip = w.end; M.t = near ? h + off : h; M.fade = fade; M.mix = fade ? 0 : 1; if (!fade) old.v.pause(); w.part = "end"; setTimeout(function () { cue("idle").catch(fail); }, 400);
  }
  function follow() {
    var w = M.walk, f = front(w.d, true), q = clamp((w.clock || 0) / (w.swap - CLIP[w.end].pre + CLIP[w.end].front), 0, 1), e = q * q * (3 - 2 * q); return { x: mix(w.ax, f.x, ease(.45, 1, q)), z: Math.min(mix(w.at, f.z, e), Math.max(w.at, M.z - 2.5)), w: 6 };
  }
  function arrive() { var w = M.walk; M.walk = null; ROOT.classList.remove("walking"); lit = null; M.at = w.d; M.home = false; shift(w.d); openPanel(w.d.id); }
  /* in a hurry: straight to the desk, and he is there when you get there */
  function skip() {
    var w = M.walk; if (!w) return; w.part = "gone"; shut(); M.walk = null; ROOT.classList.remove("walking"); lit = null; M.at = M.ok && M.on ? w.d : null; M.home = false; shift(w.d); openPanel(w.d.id);
    if (M.at) { M.want = 0; setTimeout(function () { if (M.at !== w.d) return; stand(0).then(function () { M.mix = 1; M.x = w.x1; M.z = M.to = w.z0 + w.D; M.want = 1; }); }, 260); }
  }
  /* every frame: his clock, his place, and what comes next. True when he has to be drawn again */
  function live(dt) {
    var again = M.on ? films_(dt) : false, near = !open && !asking && !M.walk && !M.at && (M.on ? M.to - cam.z > 1.7 && M.to - cam.z < M.dist + 1.5 && Math.abs(M.x) < .3 : progress() < .1);
    /* the choices are up while he is in front of you */
    if (near !== picking) { picking = near; if (!near) hush(); again = true; } if (ROOT.classList.contains("picking") !== picking) ROOT.classList.toggle("picking", picking); return again;
  }
  function films_(dt) {
    var k = P2[now], v = k.v, o = P2[1 - now], n = M.clip, w = M.walk, again = grab(k), t = v.currentTime;
    if (v.paused || v.readyState < 2) M.t = t; else { M.t += dt * v.playbackRate; var err = t - M.t; if (Math.abs(err) > .2) M.t = t; else M.t += err * Math.min(1, dt * 6); }
    if (M.mix < 1) { M.mix = M.fade ? Math.min(1, M.mix + dt / M.fade) : 1; if (!o.v.paused) grab(o); if (M.mix >= 1 && o.used) o.v.pause(); again = true; }
    if (M.a !== M.want) { var s = dt / .28; M.a = M.a < M.want ? Math.min(M.want, M.a + s) : Math.max(M.want, M.a - s); again = true; }
    if (n === "in") { var z = CLIP["in"].z, i = Math.min(z.length - 1.001, M.t * 4), j = Math.floor(i); M.z = M.to + mix(z[j], z[j + 1], i - j); if (M.t > 4.1 && !w && !M.next) { M.next = true; (M.said ? stand(.2) : Promise.resolve(talk(true))); setTimeout(function () { M.next = false; }, 900); } }
    if (n === "talk" && !w) { for (var a = 0, b = -1; a < WHEN.length; a++) if (M.t >= WHEN[a] - .05) b = a; if (b >= 0) { caption(SAYS[b][0]); lit = SAYS[b][1] ? desk(SAYS[b][1]) : null; } if ((M.t > CLIP.talk.len - .3 || v.ended) && !M.next) { M.next = true; ROOT.classList.remove("talking", "silent"); lit = null; stand(.3).then(function () { M.next = false; }); caption("So, what are you looking to do?"); } }
    if (w) {
      if (w.part === "line" && (M.t > CLIP[n].len - .12 || v.ended)) { w.part = "turn"; play("lead", .22).then(function (q) { w.part = "lead"; q.v.playbackRate = 1; setTimeout(function () { if (M.walk === w) cue(w.end).catch(fail); }, 320); }).catch(function (e) { if (e && M.walk === w) skip(); }); }
      if (w.part === "lead" && M.t >= w.swap - CLIP[w.end].pre - .03) { w.part = "swap"; cue(w.end).then(function (q) { q.used = true; return q.v.play().then(function () { if (M.walk === w) w.deck = q; else q.v.pause(); }); }).catch(function (e) { if (e && M.walk === w) skip(); }); }
      if (w.part === "swap" && w.deck) step(w);
      if (M.walk === w) { if (w.part !== "wait" && w.part !== "line") w.clock += dt; w.s = Math.max(w.s, along(w)); var p = clamp(w.s / w.D, 0, 1); if (p > 0) M.z = w.z0 + w.D * p; else if (n !== "in") M.z += (w.z0 - M.z) * Math.min(1, dt * 8); /* picked while he is still coming up: he finishes his walk first */ M.x = mix(w.x0, w.x1, ease(.4, 1, p)); if (w.part === "end" && M.t > CLIP[w.end].front - .1) { M.x = w.x1; M.z = M.to = w.z0 + w.D; arrive(); } }
      again = true;
    } else if ((n === "here" || n === "herer") && (M.t > CLIP[n].len - .25 || v.ended) && !M.next) { M.next = true; stand(.25).then(function () { M.next = false; }); }
    return again;
  }


  /* ------------------------------------------------------------------ the desk takes the request */
  var STEPS = ["deal", "structure", "looking", "reach"], NAME = { deal: "The deal", structure: "Where it stands", looking: "Looking for" }, REACH = "Understood. How do we reach you?", DONE = "Thank you. Our team will be right back to you.";
  var FIN = ["So, tell me about the deal.", "Good. Walk me through the structure.", "And what are you looking for?"];
  var LINES = {
    cre: FIN, ci: FIN,
    sales: ["So, tell me about the property.", "Good. Where does it stand today?", "And what are you looking for?"],
    lease: ["So, tell me about the space.", "Good. What terms do you have in mind?", "And what are you looking for?"],
    research: ["What market or property should we look at?", "What do you already have on it?", "And what decision is it for?"],
    uw: ["What are we underwriting?", "What do you have on hand?", "And what do you need back?"] };
  var HINT = {
    cre: ["The property, the address, its size, the occupancy and income, and where it stands today.", "The debt in place and when it matures, the equity in the deal, and the ownership.", "The proceeds, the term, recourse, your timing. Senior debt, mezzanine, preferred or joint venture equity."],
    ci: ["The company, what it does, its revenue and earnings, and what the capital is for.", "The debt in place, the collateral, and the ownership.", "The amount, a line or a term loan, and your timing."],
    sales: ["The address, the property type, its size, and whether you are selling or buying.", "The rent roll, the occupancy, the income, and any debt on it.", "The price you have in mind and your timing."],
    lease: ["The address, the size, the use, and whether you are the owner or the tenant.", "The rent, the length of the lease, the build-out, and the move-in date.", "The kind of tenant or the kind of space, and your timing."],
    research: ["The neighborhood, the property type, or the address.", "Any reports, comparables or numbers you are working from.", "A purchase, a loan, a sale, a lease, and when you decide."],
    uw: ["The property or the company, and the deal it is for.", "The rent roll, the financial statements, a term sheet, a model.", "A full model, a debt sizing or a second look, and by when."] };
  var st = { step: "deal", kind: "", ans: { deal: "", structure: "", looking: "" }, rec: null }, from = null;
  function vis(id, on) { var e = $(id); if (e) e.hidden = !on; }
  function openPanel(id) {
    var d = desk(id); if (!d) return; if (st.kind !== id || st.step === "done") { keep(); st.kind = id; st.step = "deal"; } choose(d);
    if (dead) { panel.hidden = false; put(st.step); panel.scrollIntoView({ behavior: calm ? "auto" : "smooth", block: "start" }); return; }
    from = document.activeElement; if (open) { open.card.classList.remove("on"); open.card.hidden = true; } hush(); open = d; asking = true; y0 = scrollY; put(st.step); panel.hidden = false; void panel.offsetWidth; panel.classList.add("on");
    ROOT.classList.add("at-desk", "asking"); ROOT.classList.toggle("left", d.side > 0); $("#ofLine").focus({ preventScroll: true });
  }
  function closePanel() {
    if (!asking) return; if (st.rec) st.rec.stop(); keep(); asking = false; open = null; y0 = scrollY; panel.classList.remove("on"); panel.hidden = true; ROOT.classList.remove("at-desk", "asking");
    if (from && from.isConnected && from.offsetParent) from.focus({ preventScroll: true });
  }
  function keep() { if (st.kind && st.ans[st.step] != null) st.ans[st.step] = $("#ofSaid").value.trim(); }
  function choose(d) { $("#ofWho").textContent = d.person; $("#ofDesk").textContent = d.name + " desk"; $("#ofMic span").textContent = "Tap and tell " + d.person; words(); note(""); }
  function note(t, bad) { var n = $("#ofNote"); n.textContent = t; n.hidden = !t; n.classList.toggle("bad", !!bad); }
  function words() { var i = STEPS.indexOf(st.step); $("#ofLine").textContent = st.step === "done" ? DONE : i > 2 ? REACH : (LINES[st.kind] || FIN)[i]; if (i >= 0 && i < 3 && HINT[st.kind]) $("#ofSaid").placeholder = HINT[st.kind][i]; }
  function put(k) {
    st.step = k; var talk = k !== "reach" && k !== "done"; vis("#ofTell", talk); vis("#ofForm", k === "reach"); vis("#ofDone", k === "done"); vis("#ofBack", k !== "deal" && k !== "done"); note("");
    $("#ofStep").textContent = k === "done" ? "" : (STEPS.indexOf(k) + 1) + " of " + STEPS.length; words(); if (talk) $("#ofSaid").value = st.ans[k]; if (k === "reach") $("#ofHeard").textContent = "\u201c" + st.ans.deal + "\u201d"; panel.scrollTop = 0;
  }
  function next() {
    if (st.rec) { st.rec.stop(next); return; } var v = $("#ofSaid").value.trim();
    if (!v && st.step === "deal") { note("Tell me a little about it first, by voice or by typing.", true); $("#ofSaid").focus({ preventScroll: true }); return; }
    st.ans[st.step] = v; put(STEPS[STEPS.indexOf(st.step) + 1]);
    if (innerWidth > 720) { var e = st.step === "reach" ? $("#ofForm").elements.name : $("#ofSaid"); if (e) e.focus({ preventScroll: true }); }
  }

  /* ---- voice: the browser's own speech service, or Claude's dictation when the page is a private preview there */
  var SR = window.SpeechRecognition || window.webkitSpeechRecognition, droid = /Android/i.test(navigator.userAgent), dict = null;
  if (window.claude && window.claude.use) window.claude.use("dictation").then(function (d) { dict = d; }, function () { });
  var WHY = {
    none: "This browser can\u2019t turn speech into text. Tap the box and use the microphone on your keyboard, or type it.",
    blocked: "The microphone is blocked for this page. Allow it in your browser\u2019s settings, or tap the box and use the microphone on your keyboard.",
    mic: "I can\u2019t find a working microphone. Check that it\u2019s connected, or type it here.",
    quiet: "I didn\u2019t hear anything. Try again a little louder, or type it here.",
    net: "The speech service didn\u2019t answer. Try again in a moment, or type it here."
  };
  function listen(btn, label, onText) {
    if (st.rec) { st.rec.stop(); return; }
    var ta = $("#ofSaid"), before = ta.value.trim(), txt = btn.querySelector("span"), fin = "", mid = "", fault = "", over = false, after = null, idle = 0, clean = function (s) { return s.replace(/\s+/g, " ").trim(); };
    var heard = function () { return clean(fin + " " + mid); };
    function paint() { var h = heard(); ta.value = clean(before + " " + h); ta.scrollTop = ta.scrollHeight; if (h) { clearTimeout(idle); note(""); } }
    function finish(why) {
      if (over) return; over = true; clearTimeout(idle); setTimeout(function () { if (!st.rec) hold(false); }, 4000); st.rec = null; btn.classList.remove("on"); btn.setAttribute("aria-pressed", "false"); txt.textContent = label; panel.classList.remove("hearing"); hushMusic(false);
      var h = heard();
      if (h) { ta.value = clean(before + " " + h); if (after) after(); else onText(h); } else { note(WHY[why || fault || "quiet"], true); if (innerWidth > 720) ta.focus({ preventScroll: true }); if (after && before) after(); }
    }
    function begin() {
      btn.classList.add("on"); btn.setAttribute("aria-pressed", "true"); txt.textContent = "Listening. Tap when you\u2019re done."; note(""); panel.classList.add("hearing");
      /* silence in the room while you speak: on phones the microphone cannot open while sound is playing */
      hushMusic(true);
      idle = setTimeout(function () { if (!over && !heard()) note("I\u2019m listening, but I don\u2019t hear you yet."); }, 6000);
    }
    if (dict) {
      var off = [], drop = function () { off.forEach(function (f) { if (typeof f === "function") f(); }); off = []; }, open = false, shut = function (w) { drop(); finish(w); };
      var ask_ = dict.start(); begin();
      off.push(dict.onPartial(function (e) { if (over) return; mid = " " + e.text; paint(); })); off.push(dict.onFinal(function (e) { if (over) return; fin += e.text; mid = ""; paint(); }));
      off.push(dict.onState(function (e) { if (e.state === "listening") open = true; if (e.state === "idle" && open) setTimeout(function () { shut(""); }, 60); }));
      st.rec = { stop: function (f) { after = f || after; Promise.resolve(dict.stop()).then(function () { shut(""); }, function () { shut(""); }); } };
      Promise.resolve(ask_).then(function () { open = true; }, function (e) { var c = e && e.code; shut(c === "not_granted" || c === "dismissed" ? "blocked" : "net"); });
      return;
    }
    if (!SR) { note(WHY.none, true); ta.focus({ preventScroll: true }); return; }
    var r, stopping = false, t0 = Date.now(), base = "";
    function session() {
      r = new SR(); r.lang = "en-US"; r.interimResults = true; r.continuous = !droid; r.maxAlternatives = 1;
      r.onresult = function (e) { var f = "", m = ""; for (var i = 0; i < e.results.length; i++) { var a = e.results[i], s = a[0].transcript; if (a.isFinal) { if (droid && a[0].confidence === 0 && e.results.length > 1) continue; f += s + " "; } else m += s; } fin = base + f; mid = m; paint(); };
      r.onerror = function (e) { fault = e.error === "not-allowed" || e.error === "service-not-allowed" ? "blocked" : e.error === "audio-capture" ? "mic" : e.error === "network" ? "net" : e.error === "language-not-supported" ? "none" : e.error === "no-speech" ? "quiet" : fault; if (fault && fault !== "quiet") stopping = true; };
      /* browsers end a session at the first pause; keep going until the visitor says they are done */
      r.onend = function () { fin = clean(fin + " " + mid) + " "; mid = ""; base = fin; if (!stopping && !over && Date.now() - t0 < 120000) { try { session(); return; } catch (e) { } } finish(""); };
      r.start();
    }
    try { hold(true); session(); begin(); st.rec = { stop: function (f) { after = f || after; stopping = true; try { r.stop(); } catch (e) { } setTimeout(function () { finish(""); }, 1600); } }; } catch (e) { finish("net"); }
  }
  /* some browsers reload the page when the visitor allows the microphone: come back to the same question */
  function hold(on) { try { sessionStorage.setItem("of-place", on ? JSON.stringify([Date.now(), st.step, st.kind, $("#ofSaid").value, st.ans]) : "null"); } catch (e) { } }
  function held() { try { var h = JSON.parse(sessionStorage.getItem("of-place") || "null"); hold(false); return h && Date.now() - h[0] < 90000 ? h : null; } catch (e) { return null; } }

  function wire() {
    $$("[data-pick]").forEach(function (b) { b.addEventListener("click", function () { guide(desk(b.dataset.pick)); }); b.addEventListener("pointerenter", function () { if (dead || M.walk || !M.on || ROOT.classList.contains("talking")) return; lit = desk(b.dataset.pick); }); b.addEventListener("pointerleave", function () { if (!M.walk && !ROOT.classList.contains("talking")) lit = null; }); });
    hear.addEventListener("click", function () {
      if (dead) return; if (ROOT.classList.contains("talking") && !ROOT.classList.contains("silent")) { hush(); return; } st.mute = false; setSound(true);
      if (ROOT.classList.contains("silent") && M.t < 2.6) { ROOT.classList.remove("silent"); say("talk", P2[now].v); } else talk();
    });
    skipB.addEventListener("click", function () { skip(); });
    $("#ofMic").addEventListener("click", function () { listen(this, "Tap and tell " + desk(st.kind).person, function () { note("Got it. Fix anything I misheard, then continue."); }); });
    $("#ofNext").addEventListener("click", next);
    $("#ofBack").addEventListener("click", function () { if (st.rec) st.rec.stop(); if (st.ans[st.step] != null) st.ans[st.step] = $("#ofSaid").value.trim(); put(STEPS[Math.max(0, STEPS.indexOf(st.step) - 1)]); });
    $("#ofForm").addEventListener("input", function () { $("#ofErr").hidden = true; });
    $("#ofForm").addEventListener("submit", function (e) {
      e.preventDefault(); var f = e.target, v = function (n) { return (f.elements[n].value || "").trim(); }, err = $("#ofErr"), btn = $("#ofSend");
      if (v("website")) return;
      if (!v("name") || (!v("email") && !v("phone"))) { err.textContent = "Please add your name and an email or phone number."; err.hidden = false; return; }
      err.hidden = true; btn.disabled = true;
      var data = { name: v("name"), company: v("company"), phone: v("phone"), email: v("email"), message: ["Request: Agentic Capital Markets (the floor)", "Desk: " + desk(st.kind).name + " (" + desk(st.kind).person + ")"].concat(Object.keys(NAME).map(function (k) { return NAME[k] + ": " + (st.ans[k] || "not given"); })).join("\n"), language: "en", source: location.hostname || "mosesagentic.com", page: location.pathname, sentAt: new Date().toISOString() };
      fetch(ENDPOINT, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify(data) }).then(function (r) { if (!r.ok) throw 0; btn.disabled = false; f.reset(); put("done"); st.ans = { deal: "", structure: "", looking: "" }; $("#ofDone").focus({ preventScroll: true }); })
        .catch(function () { btn.disabled = false; err.textContent = "That did not go through. Please try again, or email welcome@mosesagentic.com."; err.hidden = false; });
    });
    DESKS.forEach(function (d) {
      d.label.addEventListener("click", function () { go(d); });
      /* moving through the desks with the keyboard walks you there */
      d.label.addEventListener("focus", function () { if (d.label.matches(":focus-visible") && !open && !asking && !dead) goStop(solo ? DESKS.indexOf(d) + 1 : d.row); });
      d.card.querySelector(".fl-x").addEventListener("click", function () { leave(); }); d.card.querySelector(".fl-go").addEventListener("click", function () { openPanel(d.id); });
    });
    $$("[data-ask-marius]").forEach(function (b) { b.addEventListener("click", function () { if (dead) $(".fl-pick").scrollIntoView({ block: "center" }); else come(); }); }); $("#ofClose").addEventListener("click", closePanel);
    $("#flOn").addEventListener("click", function () { var n = Math.round(progress() * (stops.length - 1)); if (n < stops.length - 1) goStop(n + 1); });
    cv.addEventListener("click", function (e) { var r = cv.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top; if (M.walk) { skip(); return; } if (open) { if (!asking) leave(true); return; } if (onHim(x, y)) { hear.click(); return; } var d = hit(x, y); if (d) go(d); });
    document.addEventListener("keydown", function (e) { if (e.key !== "Escape" || dead) return; if (M.walk) skip(); else if (asking) closePanel(); else leave(); });
    if (matchMedia("(pointer: fine)").matches) addEventListener("pointermove", function (e) { far.x = (e.clientX / innerWidth - .5) * 2; far.y = (e.clientY / innerHeight - .5) * 2; if (e.target === cv && ready && !dead) { var r = cv.getBoundingClientRect(); var X = e.clientX - r.left, Y = e.clientY - r.top, him = !open && !M.walk && onHim(X, Y); hot = !open && !M.walk && !him ? hit(X, Y) : null; cv.style.cursor = him || hot ? "pointer" : ""; } else if (e.target !== cv) hot = null; }, { passive: true });
    /* the first click on the floor also turns the sound on, unless the visitor switched it off or is about to speak */
    ROOT.addEventListener("click", function (e) { if (dead) return; if (!M.on && !M.ok && !M.walk && !open) { M.ok = true; come(true); } if (!sound && !st.mute && !e.target.closest("#ofSound, .of-mic, #mqHear")) setSound(true); });
    soundB.addEventListener("click", function () { st.mute = sound; if (sound) { shut(); if (ROOT.classList.contains("talking")) ROOT.classList.add("silent"); } setSound(!sound); });
  }
  /* a sign or a desk is a choice too: with Marius in front of you he takes you there, otherwise you walk up to it yourself */
  function go(d) { if (picking && M.on && !M.walk) guide(d); else visit(d); }
  function onHim(x, y) { if (!M.on || !picking || M.a < .5) return false; var c = { x: cam.s, y: 0, z: cam.z }, a = project(c, 0, M.x, .32, M.z), b = project(c, 0, M.x, -EYE, M.z); return Math.abs(x - a[0]) < V.f * .3 / a[2] && y > a[1] && y < b[1]; }

  /* ------------------------------------------------------------------ sound: his voice, and a loop of music cut to the bar, so it never stumbles */
  var AC = window.AudioContext || window.webkitAudioContext, ac = null, gain = null, vocal = null, tune = null, sound = false, bank = {}, saying = null, LOOP = {"music": 91.7197, "music-city": 45.6, "music-bright": 62.9508};
  function audio() { if (!ac && AC) { ac = new AC(); gain = ac.createGain(); gain.gain.value = 0; gain.connect(ac.destination); vocal = ac.createGain(); vocal.gain.value = 1; vocal.connect(ac.destination); } return ac; }
  function allowed() { return !st.mute && !!audio() && ac.state === "running"; }
  function speech(n) { if (!AC || st.mute) return null; audio().resume(); return bank[n] || (bank[n] = fetch(BASE + "m-" + n + ".mp3").then(function (r) { if (!r.ok) throw 0; return r.arrayBuffer(); }).then(function (b) { return new Promise(function (ok, no) { ac.decodeAudioData(b, ok, no); }); }).catch(function () { delete bank[n]; return null; })); }
  /* his words start wherever his lips are */
  function say(n, v) {
    shut(); var b = speech(n), me = saying = { s: null }; if (!b) { saying = null; return; }
    b.then(function (x) { if (saying !== me || !x) return; var s = me.s = ac.createBufferSource(); s.buffer = x; s.connect(vocal); s.onended = function () { if (saying === me) { saying = null; hushMusic(!!st.rec); } }; if (v.currentTime < x.duration - .05) s.start(0, v.currentTime); hushMusic(!!st.rec); });
  }
  function shut() { if (!saying) return; var s = saying.s; saying = null; if (s) try { s.stop(); } catch (e) { } if (ac) hushMusic(!!st.rec); }
  function setSound(on) {
    sound = on && !!AC; soundB.setAttribute("aria-pressed", String(sound)); soundB.querySelector("span").textContent = sound ? "Sound on" : "Sound off"; if (!sound) { hushMusic(true); return; }
    audio().resume(); music(); if (!st.rec) hushMusic(false);
  }
  function music() {
    if (tune) return; tune = true; var name = window.__floorTune || "music", len = LOOP[name];
    fetch(BASE + name + ".mp3").then(function (r) { if (!r.ok) throw 0; return r.arrayBuffer(); }).then(function (b) { return new Promise(function (ok, no) { ac.decodeAudioData(b, ok, no); }); }).then(function (b) { if (tune !== true) return; var s = ac.createBufferSource(); s.buffer = b; s.loop = true; s.loopStart = .4; s.loopEnd = .4 + len; s.connect(gain); s.start(0, .1); tune = s; }).catch(function () { tune = null; setSound(false); });
  }
  function hushMusic(off) { if (!ac) return; var t = ac.currentTime; gain.gain.cancelScheduledValues(t); gain.gain.setTargetAtTime(off || !sound || !seen ? 0 : saying ? .12 : .42, t, off ? .12 : .5); if (off) setTimeout(function () { if (gain.gain.value < .02 && !saying && (!sound || st.rec || !seen)) ac.suspend(); }, 700); else ac.resume(); }
  function awake(on) { hushMusic(!on || !!st.rec); if (vocal) vocal.gain.value = on ? 1 : 0; if (!M.on) return; var v = P2[now].v; if (!on) v.pause(); else if (v.paused && !v.ended) { var p = v.play(); if (p && p.catch) p.catch(function () { }); } }
  document.addEventListener("visibilitychange", function () { if (!dead && document.hidden) { seen = false; awake(false); } });

  /* ------------------------------------------------------------------ start, or fall back to a still picture and a list */
  function flat(why) { if (dead) return; dead = true; if (M.walk) { M.walk = null; } if (asking) closePanel(); if (open) leave(true); hushMusic(true); P2.forEach(function (k) { k.v.pause(); }); ROOT.classList.remove("go", "live", "walking", "talking"); ROOT.classList.add("flat", "picking"); caption("What are you looking to do?"); DESKS.forEach(function (d) { d.card.hidden = false; d.card.classList.add("on"); }); if (why && window.console) console.info("floor: still view (" + why + ")"); }
  wire(); var was = held();
  if (calm) flat("less motion or data saver"); else { size(); try { start3D().then(function () { allowed(); setTimeout(function () { if (!dead && !sound && allowed()) setSound(true); }, 250); }).catch(function (e) { flat(e.message || e); }); requestAnimationFrame(tick); } catch (e) { flat(e.message || e); } }
  if (was && was[2]) { st.ans = was[4] || st.ans; openPanel(was[2]); put(was[1]); $("#ofSaid").value = was[3]; setTimeout(function () { note("The microphone is ready. Tap the button and talk."); }, 700); }
  /* for our own tests */
  window.__floor = { st: st, cam: cam, desks: DESKS, visit: visit, leave: leave, ask: openPanel, close: closePanel, get stops() { return stops; }, get ready() { return ready; }, get dead() { return dead; }, get sound() { return sound; }, get open() { return open && open.id; }, get asking() { return asking; }, M: M, get picking() { return picking; }, pick: function (id) { guide(desk(id)); }, come: come, talk: talk, skip: function () { skip(); }, look: function (x, z, y) { render({ x: x, y: 0, z: z }, y || 0); }, tune: function (n) { window.__floorTune = n; if (tune && tune.stop) tune.stop(); tune = null; if (ac) setSound(true); } };
})();
