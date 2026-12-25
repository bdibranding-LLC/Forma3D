"""Detail the static Portrait eye layers in units of one opening width."""
import numpy as np


def wet_surface(points, pigment):
    # Portrait samples the aperture in 23 rows, from the lower to upper rim.
    grid = points.reshape(23, 73, 3)
    u = np.linspace(0, 1, 73)[None, :]
    span = np.maximum(grid[-1, :, 1]-grid[0, :, 1], 1e-6)
    v = (grid[:, :, 1]-grid[0, :, 1])/span
    arch = np.sin(np.pi*u)**.78
    # A shallow meniscus with a raised lip and a fine return at the waterline.
    # Keep both boundary rows where the lid geometry seats.
    ridge = np.exp(-((v-.034)/.021)**2) - .35*np.exp(-((v-.077)/.033)**2)
    grid[1:-1, :, 2] += (.0051*arch*ridge)[1:-1]
    rgb = pigment.reshape(23, 73, 3)
    limbus = np.exp(-((u-.496)/.23)**6)
    # The existing Portrait vertex color includes the upper lid's shadow.
    # Keep a cool scleral core, vascular corners and a warm lower tear film.
    softness = .04*arch*(1-limbus*.58)*np.exp(-((v-.48)/.46)**2)
    rgb[:] = rgb * (1.08+.08*arch[...,None]) + softness[...,None]*[.84,.93,1.]
    rgb[:] += (.054*arch*np.exp(-((v-.04)/.03)**2))[..., None]*[1.,.56,.46]
    np.clip(rgb, 0, 1, out=rgb)


def fit_disk(points, pigment, globe, pupil):
    # Project a circular iris through the aperture. Applying the user box
    # height to the disk would stretch it every time the guide is adjusted.
    x, y, z = points.T
    cx, cy = (np.max(x)+np.min(x))/2, (np.max(y)+np.min(y))/2
    rx, ry = np.ptp(x)/2, np.ptp(y)/2
    r = np.hypot((x-cx)/rx, (y-cy)/ry)
    theta = np.arctan2((y-cy)/ry, (x-cx)/rx)
    scale = .90 if pupil else .948
    x[:] = cx+(x-cx)*scale
    y[:] = cy+(y-cy)*scale*rx/ry

    # Sample the actual fitted corneal surface under each vertex, including
    # its rolloff at the limbus. Where a disk is behind a lid, continue the
    # curvature inward so it cannot poke through the skin.
    grid = globe.reshape(23, 73, 3)
    axis = grid[0,:,0]
    f = np.clip((x-axis[0])/(axis[-1]-axis[0])*72, 0, 72)
    k = np.minimum(71, f.astype(int))
    t = f-k
    rows = grid[:, k]*(1-t)[None,:,None]+grid[:, k+1]*t[None,:,None]
    low = np.clip(np.sum(rows[:,:,1] <= y, axis=0)-1, 0, 21)
    col = np.arange(len(x))
    a, b = rows[low,col], rows[low+1,col]
    q = np.clip((y-a[:,1])/np.maximum(b[:,1]-a[:,1], 1e-7), 0, 1)
    hidden = np.maximum(0, np.maximum(rows[0,:,1]-y, y-rows[-1,:,1]))
    z[:] = a[:,2]+q*(b[:,2]-a[:,2]) + (.0058 if pupil else .003) - .85*hidden
    if pupil:
        pigment[:] *= .52
    else:
        # Radial fiber bundles, a broken amber collarette and a soft dark rim.
        wisps = np.sin(39*theta+1.7*np.sin(21*theta)+2.8*r)*np.sin(17*theta+1.6*r)
        rays = np.cos(57*theta+3.2*r+.74*np.sin(29*theta))
        line = np.exp(-((r-.51-.031*np.sin(18*theta)-.023*np.cos(29*theta))/.056)**2)
        ring = 1-.44*np.clip((r-.86)/.14,0,1)
        glow = 2.28+.4*wisps+.32*rays+.34*line
        pigment[:] *= (ring*glow)[:,None]
        pigment[:] += (.008*line*ring)[:,None]*[1,.43,.17]
        np.clip(pigment,0,1,out=pigment)


def lid_fold(row, index, n, x, side):
    """Displace and shade the inner lid rows. Leave roots and joins fixed."""
    upper = index >= n//2
    arch = np.sin(np.pi*(index % (n//2))/(n//2-1))**.72
    bias = 1 + .075*side + .053*np.sin(x*33)
    if upper:
        # The tarsal plate rolls back into a narrow crease above the lashes.
        delta = (0,0,0,.006,.014,-.012,.002,.003,0,0,0,0)[row]
        tone = (.89,.97,.78,.96,1.01,.59,.86,.97,1,1,1,1)[row]
    else:
        delta = (0,0,0,.003,-.002,-.004,.001,0,0,0,0,0)[row]
        tone = (.97,1,.91,.96,.94,.83,.93,.98,1,1,1,1)[row]
    return delta*arch*bias, 1+(tone-1)*arch
