# Builds dist/droyd.glb from the welded full-detail model.
import trimesh, numpy as np, subprocess, sys
src = sys.argv[1] if len(sys.argv) > 1 else '/home/claude/droyd_out/w.glb'
keep = float(sys.argv[2]) if len(sys.argv) > 2 else 0.5
s = trimesh.load(src)
g = {n: m.copy() for n, m in s.geometry.items()}
# 1) the body mesh carries a second copy of the Screen; remove it so the two don't flicker
sc = g['Screen']; lo = sc.bounds[0] - 3e-5; hi = sc.bounds[1] + 3e-5
b = g['Droyd']; v = b.vertices
inside = np.all((v >= lo) & (v <= hi), axis=1)
drop = inside[b.faces].all(axis=1)
print('body faces', len(b.faces), 'dropped (screen copy)', int(drop.sum()))
b.update_faces(~drop); b.remove_unreferenced_vertices()
# 2) thin out the two adapters (they hold most of the triangles)
# (taken from the earlier meshopt-simplified file, which keeps their flat faces clean)
lite = trimesh.load('/home/claude/droyd_out/s.glb')
for n in ('Top_Adapter', 'Bottom_Adapter'):
    before = len(g[n].faces); g[n] = lite.geometry[n].copy(); print(n, before, '->', len(g[n].faces))
# 3) the "C3 DROYD" lettering is a set of thin solids set into the Screen plate; lift their top faces
#    out as a separate part so the page can give them their own finish
parts = sc.split(only_watertight=False)
plate = max(parts, key=lambda m: len(m.faces))
tops = []
for m in parts:
    if m is plate: continue
    sel = (m.face_normals[:, 2] > 0.5) & (m.triangles_center[:, 2] > plate.bounds[1][2] - 5e-5)
    if sel.any():
        t = m.copy(); t.update_faces(sel); t.remove_unreferenced_vertices(); tops.append(t)
text = trimesh.util.concatenate(tops)
text.vertices[:, 2] = plate.bounds[1][2] + 4e-5
g['Screen'] = plate
g['Screen_Text'] = text
print('plate faces', len(plate.faces), 'lettering faces', len(text.faces), 'lettering bounds mm', np.round(text.bounds * 1000, 1).tolist())
out = trimesh.Scene()
for n in ('Droyd', 'Screen', 'Screen_Text', 'Top_Adapter', 'Bottom_Adapter'):
    m = g[n]; m.visual = trimesh.visual.ColorVisuals(m)
    out.add_geometry(m, node_name=n, geom_name=n)
out.export('/tmp/droyd_stage.glb')
subprocess.run(['gltf-transform', 'quantize', '/tmp/droyd_stage.glb', '/home/claude/droyd_demo/dist/droyd.glb'], check=True, capture_output=True)
import os; print('glb bytes', os.path.getsize('/home/claude/droyd_demo/dist/droyd.glb'))
