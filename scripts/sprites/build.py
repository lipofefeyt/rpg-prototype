"""Builds the character and monster sprites in public/sprites from freely licensed art.

    python3 scripts/sprites/build.py <LPC generator checkout> <folder with the monster art>

Only needed to change how someone looks: the results are committed. Sources:
  LPC generator   https://github.com/LiberatedPixelCup/Universal-LPC-Spritesheet-Character-Generator
  monster art     the files named in MONSTER_ART below, from the pages listed there. Renamed here:
                  bat.png = 32x32-bat-sprite.png, duck.png = duck_6.png, pike.png = Esox_lucius.png,
                  giant-rat.png = "giant rat (Sevarihk).png", imp-walk.png and imp-attack.png =
                  "walk - pitchfork.png" and "attack - pitchfork.png" of the blue imp

Output
  public/sprites/world/<name>.png   10 columns x 4 rows (up, left, down, right) of 64px frames:
                                    standing, 8 walking steps, standing while breathing in
  public/sprites/battle/<id>.png    one row, facing right: idle frames, then attack frames
  src/data/battleArt.json           frame sizes and counts of the battle strips
  src/data/artCredits.json          who made what (shown in the game), CREDITS.md the same in full

A part is refused unless its licence only asks for credit (CC0, OGA-BY, CC-BY): share-alike art
would put conditions on the whole game, and does not mix with app store copy protection.
"""
import csv, json, os, re, subprocess, sys
import numpy as np
from PIL import Image, ImageDraw

SRC, MON = os.path.abspath(sys.argv[1]), os.path.abspath(sys.argv[2])
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
FREE = ("CC0", "OGA-BY 3.0", "OGA-BY 3.0+", "OGA-BY 4.0", "CC-BY 3.0", "CC-BY 3.0+", "CC-BY 4.0")
UP, LEFT, DOWN, RIGHT = range(4)
F = 64

git = lambda *a, **k: subprocess.run(["git", "-C", SRC, *a], capture_output=True, text=True, check=True, **k).stdout
FILES = set(git("ls-tree", "-r", "--name-only", "HEAD", "spritesheets").split("\n"))
PAL = {k: json.loads(git("show", f"HEAD:palette_definitions/{k}/{k}_ulpc.json")) for k in ("cloth", "hair", "metal", "body")}
rgb = lambda h: tuple(int(h[i:i + 2], 16) for i in (1, 3, 5))
problems, credits = set(), {}

# ── Outfits ──────────────────────────────────────────────────────────────────
# A layer is (path with {a} for the animation, palette, colour); without a palette it is used as is.
# Parts whose files don't follow that pattern give {animation: path} instead.

def L(path, pal=None, color=None): return (path + "/{a}.png", pal, color)
def C(path, color): return (path + "/{a}/" + color + ".png", None, None)          # comes ready coloured
def body(kind, skin, head): return [L(f"body/bodies/{kind}", "body", skin), L(f"head/heads/{head}", "body", skin)]
def shirt(kind, color): return L(f"torso/clothes/longsleeve/longsleeve/{kind}", "cloth", color)
STAFF_BG, STAFF_FG = C("weapon/magic/simple/background", "simple"), C("weapon/magic/simple/foreground", "simple")
QUIVER = C("quiver", "quiver")

OUTFITS = {
    # heroes
    "knight": [L("cape/solid/bg", "cloth", "red"), *body("male", "light", "human/male"), L("legs/armour/plate/male", "metal", "steel"), L("feet/armour/plate/male", "metal", "steel"), L("torso/armour/plate/male", "metal", "steel"), L("cape/solid/fg", "cloth", "red"), L("shoulders/pauldrons/male", "metal", "steel"), L("hat/helmet/nasal/adult", "metal", "steel"), L("hat/accessory/plumage/adult", "cloth", "red")],
    "mage": [STAFF_BG, *body("female", "light", "human/female"), L("feet/boots/basic/thin", "cloth", "brown"), L("legs/skirts/plain/thin", "cloth", "blue"), shirt("female", "blue"), L("torso/waist/sash/female", "cloth", "yellow"), L("hair/curtains_long/adult", "hair", "chestnut"), L("hat/magic/celestial/adult", "cloth", "blue"), L("hat/magic/celestial/trim/adult", "metal", "gold"), STAFF_FG],
    "ranger": [QUIVER, *body("male", "amber", "human/male"), L("legs/pants/male", "cloth", "walnut"), L("feet/boots/basic/male", "cloth", "brown"), shirt("male", "forest"), L("torso/armour/leather/male"), L("hat/cloth/hood/adult", "cloth", "forest")],
    # townsfolk
    "elder": [STAFF_BG, *body("male", "light", "human/male_elderly"), L("feet/shoes/basic/male", "cloth", "brown"), L("legs/skirts/plain/male", "cloth", "purple"), shirt("male", "purple"), C("torso/waist/belt_robe/male", "white"), L("hair/curtains_long/adult", "hair", "white"), L("beards/beard/winter/male", "hair", "white"), STAFF_FG],
    "guard": [*body("male", "amber", "human/male"), L("legs/pants/male", "cloth", "charcoal"), L("feet/boots/basic/male", "cloth", "black"), L("torso/chainmail/male"), C("torso/jacket/tabard/male", "blue"), L("beards/mustache/chevron", "hair", "dark_brown"), L("hat/helmet/kettle/adult", "metal", "steel"), C("shield/crusader/fg/male", "crusader")],
    "innkeeper": [*body("female", "light", "human/female"), L("feet/shoes/basic/thin", "cloth", "brown"), L("legs/skirts/plain/thin", "cloth", "maroon"), shirt("female", "maroon"), C("torso/aprons/apron_full/female", "white"), L("hair/bangs_bun/adult", "hair", "chestnut")],
    "merchant": [C("backpack/basket/bg", "round"), *body("male", "light", "human/male"), L("legs/pants/male", "cloth", "brown"), L("feet/boots/fold/male", "cloth", "leather"), shirt("male", "green"), L("torso/waist/belt_leather/male", "cloth", "leather"), C("backpack/basket/fg", "round"), L("hair/buzzcut/adult", "hair", "ginger"), L("beards/mustache/handlebar", "hair", "ginger"), L("hat/cloth/leather_cap/adult", "cloth", "leather"), L("hat/cloth/leather_cap/feather/adult", "cloth", "red")],
    "miner": [*body("male", "bronze", "human/male"), L("legs/pants/male", "cloth", "slate"), L("feet/boots/basic/male", "cloth", "brown"), shirt("male", "orange"), L("torso/aprons/suspenders/male", "cloth", "brown"), L("beards/beard/medium", "hair", "black"), L("hat/helmet/kettle/adult", "metal", "brass")],
    "innkeeper2": [*body("male", "amber", "human/male"), L("legs/pants/male", "cloth", "bluegray"), L("feet/shoes/basic/male", "cloth", "brown"), shirt("male", "sky"), C("torso/aprons/apron/male", "white"), L("hair/balding/adult", "hair", "gray"), L("beards/mustache/walrus", "hair", "gray")],
    "fisherman": [*body("male", "olive", "human/male_elderly"), L("legs/pants/male", "cloth", "tan"), L("feet/boots/fold/male", "cloth", "walnut"), shirt("male", "teal"), L("torso/aprons/overalls/male", "cloth", "tan"), L("hair/buzzcut/adult", "hair", "gray"), L("beards/beard/medium", "hair", "gray"), L("hat/cloth/bandana2/adult", "cloth", "white")],
    "sailor": [*body("male", "bronze", "human/male"), L("legs/pants/male", "cloth", "navy"), L("feet/shoes/basic/male", "cloth", "black"), shirt("male", "white"), L("torso/waist/sash/male", "cloth", "red"), L("beards/beard/trimmed", "hair", "black"), L("hat/cloth/bandana/adult", "cloth", "red")],
    "hermit": [*body("male", "light", "human/male_gaunt"), L("feet/sandals/male", "cloth", "brown"), L("legs/skirts/plain/male", "cloth", "walnut"), shirt("male", "walnut"), C("torso/waist/belt_robe/male", "white"), L("beards/beard/winter/male", "hair", "ash"), L("hat/cloth/hood/adult", "cloth", "walnut")],
    "smith": [*body("female", "amber", "human/female"), L("legs/pants/thin", "cloth", "charcoal"), L("feet/boots/basic/thin", "cloth", "brown"), shirt("female", "gray"), L("torso/aprons/overalls/female", "cloth", "leather"), L("hair/bangs_bun/adult", "hair", "redhead")],
    "innkeeper3": [*body("male", "brown", "human/male"), L("legs/pants/male", "cloth", "brown"), L("feet/shoes/basic/male", "cloth", "leather"), shirt("male", "green"), C("torso/aprons/apron/male", "tan"), L("hair/twists_fade/adult", "hair", "black"), L("beards/beard/trimmed", "hair", "black")],
    "scout": [QUIVER, *body("female", "light", "human/female"), L("legs/pants/thin", "cloth", "tan"), L("feet/boots/fold/thin", "cloth", "brown"), shirt("female", "lavender"), L("torso/armour/leather/female"), L("hair/bob/adult", "hair", "blonde"), L("hat/cloth/leather_cap/adult", "cloth", "forest"), L("hat/cloth/leather_cap/feather/adult", "cloth", "white")],
    # bosses (the Cavern Warden is made from the golem below)
    "briarqueen": [C("body/wings/monarch/base/bg", "forest"), C("body/wings/monarch/edge/bg", "black"), *body("female", "pale_green", "human/female"), L("legs/skirts/belle/thin", "cloth", "forest"), L("torso/clothes/longsleeve/scoop/female", "cloth", "green"), L("hair/curtains_long/adult", "hair", "rose"), L("head/horns/backwards/adult/bg", "cloth", "walnut"), L("head/horns/backwards/adult/fg", "cloth", "walnut"), C("body/wings/monarch/base/fg", "forest"), C("body/wings/monarch/edge/fg", "black")],
    "grukk": [L("cape/tattered/bg", "cloth", "maroon"), *body("male", "green", "orc/male"), L("legs/pants/male", "cloth", "walnut"), L("feet/boots/rimmed/male", "cloth", "brown"), L("torso/armour/legion/male", "metal", "bronze"), L("cape/tattered/fg", "cloth", "maroon"), L("shoulders/bauldron/male", "metal", "iron"), L("hat/accessory/horns_upward/bg/adult"), L("hat/helmet/barbarian/adult", "metal", "iron"), L("hat/accessory/horns_upward/fg/adult")],
}
# only seen in battle
SPRITES = {
    "hedge": [C("body/wings/pixie/solid/bg", "bright_green"), *body("child", "pale_green", "human/child"), C("torso/clothes/shirt/child", "green"), C("legs/pants/child", "green"), L("hair/curls_large/adult/fg", "hair", "green"), C("body/wings/pixie/solid/fg", "bright_green")],
    "briar": [C("body/wings/pixie/solid/bg", "maroon"), *body("child", "lavender", "human/child"), C("torso/clothes/shirt/child", "red"), C("legs/pants/child", "black"), L("hair/curls_large/adult/fg", "hair", "red"), L("head/horns/backwards/child/fg", "cloth", "walnut"), C("body/wings/pixie/solid/fg", "maroon")],
    "wraith": [L("cape/tattered/bg", "cloth", "charcoal"), L("body/bodies/skeleton"), L("head/heads/skeleton/adult"), L("legs/skirts/plain/male", "cloth", "charcoal"), shirt("male", "charcoal"), L("cape/tattered/fg", "cloth", "charcoal"), L("hat/cloth/hood/adult", "cloth", "charcoal")],
}

def armed(bg, fg): return lambda layers: [(bg, None, None), *layers, (fg, None, None)]
SWORD = armed({"walk": "weapon/sword/arming/universal/bg/walk/steel.png", "slash": "weapon/sword/arming/attack_slash/bg/steel.png"},
              {"walk": "weapon/sword/arming/universal/fg/walk/steel.png", "slash": "weapon/sword/arming/attack_slash/fg/steel.png"})
MACE = armed({"walk": "weapon/blunt/mace/universal_behind/walk/mace.png", "slash": "weapon/blunt/mace/attack_slash/behind/mace.png"},
                {"walk": "weapon/blunt/mace/walk/mace.png", "slash": "weapon/blunt/mace/attack_slash/mace.png"})
BOW = armed({"walk": "weapon/ranged/bow/normal/walk/background/normal.png", "shoot": "weapon/ranged/bow/normal/universal/background/shoot/normal.png"},
            {"walk": "weapon/ranged/bow/normal/walk/foreground/normal.png", "shoot": "weapon/ranged/bow/normal/universal/foreground/shoot/normal.png"})
# species id: (layers, attack animation, its frames, frame that lands, size of a pixel relative to a person's)
FIGHTERS = {
    1: (BOW(OUTFITS["ranger"]), "shoot", 13, 9, 1),
    4: (OUTFITS["mage"], "spellcast", 7, 5, 1),
    7: (SWORD(OUTFITS["knight"]), "slash", 6, 4, 1),
    63: (SPRITES["hedge"], "walk", 9, 4, 1),
    211: (SPRITES["briar"], "walk", 9, 4, 1),
    92: (SPRITES["wraith"], "slash", 6, 4, 1),
    201: (OUTFITS["briarqueen"], "spellcast", 7, 5, 1.25),
    202: (MACE(OUTFITS["grukk"]), "slash", 6, 4, 1.25),
}

FLOATS = {92: 5, 63: 5, 211: 5}  # these hover above the ground

# ── Licences ─────────────────────────────────────────────────────────────────

CRED = {r["filename"].strip(): r for r in csv.DictReader(open(os.path.join(SRC, "CREDITS.csv"), errors="replace"))} if os.path.exists(os.path.join(SRC, "CREDITS.csv")) else {}

FOLDERS = {}
for f, r in CRED.items(): FOLDERS.setdefault(f.rpartition("/")[0] if f.endswith(".png") else f, []).append(r)

def credit(path):
    """Records who made a part, from its own line in CREDITS.csv or else from its folder's lines."""
    folder, rows = path.rpartition("/")[0], [CRED[path]] if path in CRED else []
    while not rows and folder:
        rows = FOLDERS.get(folder, [])
        if not rows: folder = folder.rpartition("/")[0]
    if not rows: problems.add("no credit entry: " + path); return
    for r in rows:
        lic = [x.strip() for x in r["licenses"].split(",")]
        good = [x for x in lic if x in FREE]
        if not good: problems.add(f"licence {lic}: {path}"); return
        e = credits.setdefault("LPC " + folder, dict(authors=[], licence=good[0], urls=[]))
        e["authors"] += [a.strip() for a in re.split("[,;]| by ", r["authors"]) if a.strip() and a.strip() != "walk and down" and a.strip() not in e["authors"]]
        e["urls"] += [u.strip() for u in r["urls"].split(",") if u.strip() and u.strip() not in e["urls"]]

OGA = "https://opengameart.org/content/"
REDSHRIKE = ["Stephen Challener (Redshrike)", "William.Thompsonj"]
# title, authors, licence and page of everything that isn't from the LPC generator (read from those pages)
MONSTER_ART = {
    "wolfsheet2_0.png": ("[LPC] Wolf Animation", REDSHRIKE, "OGA-BY 3.0", OGA + "lpc-wolf-animation"),
    "golem-walk.png": ("[LPC] Golem", REDSHRIKE, "OGA-BY 3.0", OGA + "lpc-golem"),
    "golem-atk.png": ("[LPC] Golem", REDSHRIKE, "OGA-BY 3.0", OGA + "lpc-golem"),
    "imp-walk.png": ("[LPC] Imp 2", REDSHRIKE, "OGA-BY 3.0", OGA + "lpc-imp-2"),
    "imp-attack.png": ("[LPC] Imp 2", REDSHRIKE, "OGA-BY 3.0", OGA + "lpc-imp-2"),
    "bird_2_black.png": ("[LPC] Birds", ["bluecarrot16", "commissioned by castelonia"], "OGA-BY 3.0", OGA + "lpc-birds"),
    "bird_2_eagle.png": ("[LPC] Birds", ["bluecarrot16", "commissioned by castelonia"], "OGA-BY 3.0", OGA + "lpc-birds"),
    "bat.png": ("Bat sprite", ["bagzie"], "OGA-BY 3.0", OGA + "bat-sprite"),
    "giant-rat.png": ("[LPC] bears, deer, lions and more", ["tapatilorenzo", "Sevarihk"], "CC-BY 4.0", OGA + "lpc-bears-deer-lions-and-more"),
    "boar.png": ("Pigs Rework", ["Daniel Eddeland (daneeklu)", "Jordan Irwin (AntumDeluge)"], "CC-BY 3.0", OGA + "pigs-rework"),
    "duck.png": ("Duck", ["Dave Newton (devnewton)"], "OGA-BY 3.0", OGA + "duck-0"),
    "pike.png": ("Fish (DB32)", ["ARoachIFoundOnMyPillow"], "CC0", OGA + "fish-db32"),
}

def monster(file):
    title, authors, licence, url = MONSTER_ART[file]
    assert licence in FREE
    credits[title] = dict(authors=authors, licence=licence, urls=[url])
    return Image.open(os.path.join(MON, file)).convert("RGBA")

# ── Assembling ───────────────────────────────────────────────────────────────

def recolor(im, pal, color):
    if not pal: return im
    ramps = PAL[pal]
    if color not in ramps: problems.add(f"no {pal} colour {color}"); return im
    seen = {p[:3] for _, p in im.getcolors(1 << 20) if p[3]}
    base = max(ramps, key=lambda k: sum(rgb(c) in seen for c in ramps[k]))
    return swap(im, {rgb(a): rgb(b) for a, b in zip(ramps[base], ramps[color])})

def swap(im, table):
    a = np.array(im); out = a.copy()
    code = (a[..., 0].astype(int) << 16) | (a[..., 1].astype(int) << 8) | a[..., 2]
    for (r, g, b), to in table.items(): out[..., :3][(code == (r << 16 | g << 8 | b)) & (a[..., 3] > 0)] = to
    return Image.fromarray(out, "RGBA")

def tint(im, fn):
    """Recolours every visible pixel with fn(brightness 0..1, r, g, b)."""
    return swap(im, {p[:3]: tuple(max(0, min(255, round(v))) for v in fn(sum(p[:3]) / 765, *p[:3])) for _, p in im.getcolors(1 << 20) if p[3]})

def assemble(name, layers, anim, cols, size=F):
    """The given animation of a character, [cols] frames x 4 directions of [size]px, everything centred."""
    sheet = Image.new("RGBA", (size * cols, size * 4))
    for path, pal, color in layers:
        p = path.get(anim, "") if isinstance(path, dict) else path.replace("{a}", anim)
        if "spritesheets/" + p not in FILES: problems.add(f"{name}: no {anim} for {path}"); continue
        im = Image.open(os.path.join(SRC, "spritesheets", p)).convert("RGBA")
        credit(p)
        fs = im.height // 4
        if im.width < fs * cols: problems.add(f"{name}: {im.size} is too small for {cols} frames: {p}"); continue
        im = recolor(im.crop((0, 0, fs * cols, fs * 4)), pal, color)
        for r in range(4):
            for c in range(cols):
                f = im.crop((c * fs, r * fs, c * fs + fs, r * fs + fs))
                sheet.alpha_composite(f, (c * size + (size - fs) // 2, r * size + (size - fs) // 2)) if fs <= size else problems.add(f"{name}: frame {fs} > {size}: {p}")
    return sheet

def breathe(f, line):
    """Breathing in: everything above [line] sinks by one pixel."""
    o = f.copy(); o.paste((0, 0, 0, 0), (0, 0, f.width, line)); o.alpha_composite(f.crop((0, 0, f.width, line - 1)), (0, 1))
    return o

def grid(im, r, c, w=F, h=F): return im.crop((c * w, r * h, c * w + w, r * h + h))

def world_sheet(name, frames_of):
    """frames_of(row) gives the standing frame followed by 8 steps."""
    out = Image.new("RGBA", (F * 10, F * 4))
    for r in range(4):
        fs = frames_of(r); fs = [*fs, breathe(fs[0], 46)]
        for c, f in enumerate(fs):
            cell = Image.new("RGBA", (F, F)); ImageDraw.Draw(cell).ellipse((19, 56, 44, 62), fill=(0, 0, 0, 70))
            cell.alpha_composite(f); out.paste(cell, (c * F, r * F))
    save(out, f"public/sprites/world/{name}.png")

def save(im, rel):
    p = os.path.join(ROOT, rel); os.makedirs(os.path.dirname(p), exist_ok=True); im.save(p, optimize=True)

BATTLE = {}
def battle_strip(sid, idle, attack, hit, px, fps=2, lift=0, note=""):
    """Writes one species' strip. hit = attack frame at which the blow lands, px = size of its pixels
    relative to a person's, lift = how far (in its own pixels) it floats above the ground."""
    fs = idle + attack
    bottom = idle[0].getbbox()[3]
    x0, _, x1, _ = idle[0].getbbox(); mid = (x0 + x1) // 2
    boxes = [f.getbbox() for f in fs]
    half = max(max(mid - b[0], b[2] - mid) for b in boxes)
    top, low = min(b[1] for b in boxes), max(b[3] for b in boxes)
    w, h = half * 2, low - top
    out = Image.new("RGBA", (w * len(fs), h))
    for i, f in enumerate(fs):
        pad = Image.new("RGBA", (f.width + 2 * w, f.height)); pad.paste(f, (w, 0))
        out.paste(pad.crop((w + mid - half, top, w + mid + half, low)), (i * w, 0))
    save(out, f"public/sprites/battle/{sid}.png")
    x0, y0, x1, _ = idle[0].getbbox()
    # what touches the ground (or, in the air, most of the body) carries the shadow
    fx0, _, fx1, _ = (x0, 0, x1, 0) if lift else idle[0].crop((0, bottom - 7, idle[0].width, bottom)).getbbox()
    BATTLE[str(sid)] = dict(w=w, h=h, idle=len(idle), attack=len(attack), hit=hit, fps=fps, px=px, feet=bottom - top + lift, footX=(fx0 + fx1) // 2 - mid, footW=fx1 - fx0, bodyW=x1 - x0, bodyH=bottom - y0)


# ── Everything ───────────────────────────────────────────────────────────────

flip = lambda im: im.transpose(Image.Transpose.FLIP_LEFT_RIGHT)

def people():
    for name, layers in OUTFITS.items():
        walk = assemble(name, layers, "walk", 9)
        world_sheet(name, lambda r: [grid(walk, r, c) for c in range(9)])
    for sid, (layers, anim, n, hit, px) in FIGHTERS.items():
        size = {"slash": 192, "shoot": 128}.get(anim, F)
        stand = grid(assemble(str(sid), layers, "walk", 1, size), RIGHT, 0, size, size)
        sheet = assemble(str(sid), layers, anim, n, size)
        frames = [stand, breathe(stand, size // 2 + 14), *(grid(sheet, RIGHT, c, size, size) for c in range(n))]
        if sid == 92: frames = [ghostly(f) for f in frames]
        battle_strip(sid, frames[:2], frames[2:], hit, px, lift=FLOATS.get(sid, 0))

def ghostly(f):
    """See-through, and fading away towards where the feet would be."""
    o = f.copy(); px = o.load(); foot = f.height // 2 + 29
    for y in range(o.height):
        k = 0.92 * max(0, min(1, (foot - y) / 18))
        for x in range(o.width):
            r, g, b, a = px[x, y]
            if a: px[x, y] = (r, g, b, round(a * k))
    return o

def animals():
    G = lambda im, r, cs, w, h, x0=0: [im.crop((x0 + c * w, r * h, x0 + c * w + w, r * h + h)) for c in cs]
    wolf = monster("wolfsheet2_0.png")
    stand = G(wolf, 3, [0], 64, 32, 320)[0]
    battle_strip(210, [stand, breathe(stand, 20)], G(wolf, 5, [1, 2, 3, 4], 64, 32, 320), 1, 1.25)
    rat = monster("giant-rat.png")
    battle_strip(19, G(rat, 2, [10, 9], 80, 64), G(rat, 2, [2, 3, 1, 4], 80, 64), 2, 1)
    boar = monster("boar.png")
    stand = G(boar, 1, [0], 64, 64)[0]
    battle_strip(212, [stand, breathe(stand, 46)], G(boar, 1, [1, 0, 2], 64, 64), 1, 1.25)
    imp, jab = monster("imp-walk.png"), monster("imp-attack.png")
    battle_strip(25, G(imp, 3, [0, 1, 2, 1], 64, 64), G(jab, 3, [0, 3, 1, 2], 64, 64), 2, 1, fps=5)
    crow, hawk, bat = monster("bird_2_black.png"), monster("bird_2_eagle.png"), monster("bat.png")
    crow = tint(crow, lambda v, r, g, b: (v * 150, v * 150, v * 175) if r - b in range(30, 110) else (r, g, b))        # all black, but for the beak
    hawk = tint(hawk, lambda v, r, g, b: (r * .86, g * .68, b * .45) if min(r, g, b) > 120 else (r * 1.15, g * 1.1, b))  # a sandy head
    battle_strip(16, G(crow, 3, [0, 1, 2, 1], 32, 32), G(crow, 3, [0, 1, 2], 32, 32), 2, 1.5, fps=8, lift=9)
    battle_strip(213, G(hawk, 3, [0, 1, 2, 1], 32, 32), G(hawk, 3, [0, 1, 2], 32, 32), 2, 1.75, fps=7, lift=9)
    battle_strip(41, G(bat, 1, [1, 2, 3, 2], 32, 32), G(bat, 1, [1, 2, 3], 32, 32), 2, 1.5, fps=9, lift=9)
    # the pike is a single picture: its tail half sways up and down
    pike = monster("pike.png"); pike = flip(pike.crop((0, 0, 48, 16)))
    fish = Image.new("RGBA", (48, 20)); fish.paste(pike, (0, 2))
    def sway(d):
        o = fish.copy()
        for x in range(20):
            dy = round(d * (20 - x) / 10); col = fish.crop((x, 0, x + 1, 20)); o.paste((0, 0, 0, 0), (x, 0, x + 1, 20)); o.paste(col, (x, dy))
        return o
    battle_strip(129, [sway(0), sway(-1), sway(0), sway(1)], [sway(-1), sway(1), sway(0)], 1, 1.5, fps=5, lift=8)
    # the mallard is drawn at twice everyone else's detail
    duck = monster("duck.png"); poses = []
    for box in ((0, 0, 139, 108), (140, 0, 279, 120), (0, 128, 139, 218)):
        f = duck.crop(box); alpha = f.load()
        x, y = next((x, y) for x in range(f.width) for y in range(f.height) if alpha[x, y][3])   # tip of the beak
        o = Image.new("RGBA", (144, 200)); o.paste(f, (2 - x, 90 - y)); poses.append(flip(o).resize((72, 100), Image.Resampling.NEAREST))
    up, down, mid = poses
    battle_strip(54, [up, mid, down, mid], [up, mid, down], 2, 1, fps=8, lift=16)

def golems():
    walk, swing = monster("golem-walk.png"), monster("golem-atk.png")
    looks = {74: (1, lambda v, r, g, b: (r * .55 + v * 120, g * .5 + v * 100, b * .4 + v * 75)),
             200: (1.25, lambda v, r, g, b: (r * .62 + v * 105, g * .42 + v * 40, b * .75 + v * 95))}
    for sid, (px, fn) in looks.items():
        im = tint(swing, fn); fs = [grid(im, 3, c, 64, 96) for c in range(7)]
        battle_strip(sid, [fs[0], breathe(fs[0], 76)], fs[1:], 3, px)
    im = tint(walk, looks[200][1])
    world_sheet("warden", lambda r: [grid(im, r, c) for c in (0, 1, 2, 3, 4, 5, 6, 0, 1)])

def checkout():
    """The generator is huge, so its checkout may be sparse: fetch just the parts used."""
    every = [l for ls in [*OUTFITS.values(), *(f[0] for f in FIGHTERS.values())] for l in ls]
    anims = {"walk", *(f[1] for f in FIGHTERS.values())}
    need = {p.get(a, "") if isinstance(p, dict) else p.replace("{a}", a) for p, _, _ in every for a in anims}
    need = sorted(n for n in need if "spritesheets/" + n in FILES)
    git("sparse-checkout", "set", "--no-cone", "--stdin", input="\n".join("/spritesheets/" + n for n in need) + "\n/CREDITS.csv\n")

def write_credits():
    by = {}
    for title, c in credits.items():
        key = "Liberated Pixel Cup characters" if title.startswith("LPC ") else title
        e = by.setdefault(key, dict(title=key, authors=[], licences=[]))
        e["authors"] += [a for a in c["authors"] if a not in e["authors"]]
        e["licences"] += [c["licence"].rstrip("+")] if c["licence"].rstrip("+") not in e["licences"] else []
    for e in by.values():   # "ElizaWy" is also listed as "Eliza Wyatt (ElizaWy)"
        full = {a.lower() for a in e["authors"] if "(" in a}
        seen = set(); names = []
        for a in e["authors"]:
            k = a.lower()
            if k in seen or ("(" not in a and any(f"({k}" in f or f.startswith(k + " (") for f in full)): continue
            seen.add(k); names.append(a)
        e["authors"] = names
    order = sorted(by.values(), key=lambda e: (not e["title"].startswith("Liberated"), e["title"].strip("[]")))
    for e in order: e["licences"].sort()
    json.dump(order, open(os.path.join(ROOT, "src/data/artCredits.json"), "w"), indent=1, ensure_ascii=False)
    md = ["# Art credits", "", "The characters and monsters are made from art by the people below. The parts were recoloured, combined and",
          "cropped by `scripts/sprites/build.py`, which writes this file.", ""]
    for title, c in sorted(credits.items(), key=lambda kv: (kv[0].startswith("LPC "), kv[0].strip("[]"))):
        md += [f"- **{title}** ({c['licence']}): {', '.join(c['authors'])}", *(f"  - {u}" for u in c["urls"])]
    md += ["", "Licences: [CC0](https://creativecommons.org/publicdomain/zero/1.0/), [OGA-BY 3.0](https://opengameart.org/content/oga-by-30-faq),",
           "[OGA-BY 4.0](https://opengameart.org/content/oga-by-40-faq), [CC-BY 3.0](https://creativecommons.org/licenses/by/3.0/), [CC-BY 4.0](https://creativecommons.org/licenses/by/4.0/).", ""]
    open(os.path.join(ROOT, "CREDITS.md"), "w").write("\n".join(md))

if __name__ == "__main__":
    if "--no-checkout" not in sys.argv: checkout()
    if not CRED: sys.exit("The generator's CREDITS.csv was missing; it is there now, so run this again.")
    people(); animals(); golems()
    if problems: sys.exit("Not finished:\n  " + "\n  ".join(sorted(problems)))
    json.dump(BATTLE, open(os.path.join(ROOT, "src/data/battleArt.json"), "w"), indent=1)
    write_credits()
    print(len(OUTFITS) + 1, "world sheets,", len(BATTLE), "battle strips,", len(credits), "credits")
