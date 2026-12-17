"""Index the pre-existing local Brandon scalp catalog. Run with the folder containing both hairstyle previews."""
import argparse
from collections import Counter
from pathlib import Path
import json
import re
import shutil
import struct
from zipfile import ZipFile

APP = Path(__file__).resolve().parents[1]
HAIR = APP / "public" / "hair"
EMBEDDED = {"7639e2345883a720": 1, "dad885c62fa83e03": 2}
NAMES = {
    "afropuff":"Afro puff", "buzzcut":"Buzz cut", "combover":"Comb over",
    "boxbraid":"Box braids", "dutchbraid":"Dutch braid", "frenchbraid":"French braid",
    "headbandbraid":"Headband braid", "halfbun":"Half bun", "topknot":"Top knot",
    "eartuck":"Ear tuck", "fingerwave":"Finger wave", "flattop":"Flat top",
    "fohawk":"Faux hawk", "hightop":"High top", "crew":"Crew cut",
}
def load(path):
    return json.loads(path.read_bytes())

def main(base):
    original = base / "brandon-hairstyles-preview-v1"
    rounded = base / "brandon-hairstyles-rounded-preview-v1"
    catalog = load(original / "catalog.json")
    source = load(rounded / "styles.json")
    growth = load(original / "growth.json")
    assert set(x["root"] for x in source)==set(catalog["scalp"])
    widths = {}
    with ZipFile(original / "original-pages.zip") as pages:
        for key in growth:
            blob = pages.read(key+"/sys.bin")
            widths[key] = struct.unpack_from("<e",blob,0xf0)[0] > 0 and any(blob[0x110:0x120])
    (HAIR / "views").mkdir(exist_ok=True,parents=True)
    rows, skipped = [], []
    counters = Counter()
    for item in source:
        key=item["root"]
        all_pieces=catalog["roots"][key]["pieces"]
        pieces=[x for x in all_pieces if x in growth]
        if not pieces:
            assert not item["displayed"]
            skipped.append(dict(root=key,name=item["name"],reason="Accessory band with no hair guides"))
            continue
        assert sum(growth[x]["full_grown"] for x in pieces)==item["full_grown"]
        name=item["name"]
        start,tail=name.split("_"+item["frame"]+"_",1)
        group=start.rsplit("_",1)[-1]
        prefix=start[:-len(group)].strip("_")
        family=group.removeprefix("hair").removeprefix("wigs")
        family=NAMES.get(family,family.capitalize())
        if group.startswith("wigs"):family+=" wig"
        owner=re.sub(r"^(cs_|sc_|u_[mf]_[mo]_)","",prefix).replace("_"," ").title()
        variant,texture,*other=tail.split("_")
        length=next((int(x[1:]) for x in other if re.fullmatch("l[0-9]+",x)),None)
        counters[family]+=1
        label=family+" "+str(counters[family]).zfill(2)
        style=dict(root=key,name=name,frame=item["frame"],label=label,family=family,texture=texture.capitalize(),
                   length=length,owner=owner,pieces=pieces,flags=item["flags"],strands=item["full_grown"],
                   samples=item["displayed"],approxWidths=sum(not widths[x] for x in pieces),
                   missingPieces=[x for x in all_pieces if x not in pieces],id=EMBEDDED.get(key,key))
        rows.append(style)
        src=rounded/"views"/(key+".jpg")
        assert src.read_bytes().startswith(b"\xff\xd8")
        shutil.copyfile(src,HAIR/"views"/src.name)
    assert len(set(r["id"] for r in rows)) == len(rows) == 632
    assert len(set(x for r in rows for x in r["pieces"])) == 2975
    assert set(EMBEDDED).issubset(r["root"] for r in rows)
    out=dict(version=1,styles=rows,unavailable=skipped)
    (HAIR/"catalog.json").write_text(json.dumps(out,separators=(",",":")),encoding="utf8")
    print("Styles",len(rows),"Unavailable",len(skipped),"Families",len(counters),"Fallback widths",sum(r["approxWidths"]>0 for r in rows))
    print("Strands",sum(x["strands"] for x in rows),"Unique pieces",len(growth))
if __name__=="__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("source",type=Path)
    main(parser.parse_args().source)
