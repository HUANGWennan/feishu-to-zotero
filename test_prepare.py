import json, shutil, sys, tempfile
from pathlib import Path
from prepare import prepare, valid


def fixture(folder):
    key = "ExampleImage0001"
    (folder / "media").mkdir(parents=True)
    (folder / "maps").mkdir()
    shutil.copy(Path(__file__).with_name("fixture.png"), folder / "media" / key)
    entries = []
    for i in range(2):
        token = "ExampleMindnote000" + str(i)
        entries.append(
            dict(
                title="Demo & " + str(i),
                url="https://example.feishu.cn/mindnotes/" + token + "?ignore=yes",
            )
        )
        nodes = [
            dict(
                node_id=str(j),
                parent_id=str(j - 1),
                texts=[dict(text=dict(content="Node <" + str(j) + ">"))],
            )
            for j in range(7)
        ]
        nodes[1]["images"] = [dict(token=key, width=240)]
        nodes[2]["notes"] = [dict(text=dict(content="$$x^2$$"))]
        (folder / "maps" / (token + ".json")).write_text(json.dumps(dict(nodes=nodes)))
    rows = prepare(folder, entries)
    assert len(rows) == 2
    for r in rows:
        assert r["nodes"] == 7 and r["images"] == {key: "image/png"}
        assert all(
            t in r["html"]
            for t in ("<h6", "<li>", "$$x^2$$", "Node &lt;", "/mindnotes/")
        )
        assert "ignore=yes" not in r["html"]
    try:
        valid("../unsafe/path")
    except ValueError:
        pass
    else:
        raise AssertionError("Invalid path accepted")


if __name__ == "__main__":
    if len(sys.argv) > 1:
        fixture(Path(sys.argv[1]))
    else:
        with tempfile.TemporaryDirectory() as tmp:
            fixture(Path(tmp))
    print("Synthetic maps passed")
