#!/usr/bin/env python3
"""把班级花名册 xlsx 转成账号导入用的 roster.tsv。

用法：
  python3 deploy/roster-from-xlsx.py 名单.xlsx 初始密码 > roster.tsv
  npm run account -- import roster.tsv
  rm -f roster.tsv          # 明文密码文件用完即删

说明：脚本会读取所有工作表里表头为“学号”的列（支持同一行多组“学号/姓名”并排
布局，例如注册表分两栏），按学号合并去重，并检查姓名是否冲突、学号是否符合
平台规则（2-32 位字母、数字、下划线、连字符）。
"""

import re
import sys
import zipfile

MIN_ID, MAX_ID = 2, 32


def cells_of(xml, shared):
    rows = {}
    for rnum, body in re.findall(r'<row[^>]*r="(\d+)"[^>]*>(.*?)</row>', xml, re.S):
        row = {}
        for col, _, attrs, inner in re.findall(
            r'<c[^>]*r="([A-Z]+)(\d+)"([^>]*)(?:/>|>(.*?)</c>)', body, re.S
        ):
            inner = inner or ""
            t = re.search(r't="([^"]+)"', attrs)
            v = re.search(r"<v>(.*?)</v>", inner, re.S)
            isn = re.search(r"<is>(.*?)</is>", inner, re.S)
            if t and t.group(1) == "s" and v:
                row[col] = shared[int(v.group(1))].strip()
            elif isn:
                row[col] = re.sub(r"<[^>]+>", "", isn.group(1)).strip()
            elif v:
                row[col] = v.group(1).strip()
        rows[int(rnum)] = row
    return rows


def sheet_pairs(xml, shared):
    rows = cells_of(xml, shared)
    header = next((r for r, v in rows.items() if any(x == "学号" for x in v.values())), None)
    pairs = []
    if header is None:
        return pairs
    for col in sorted(c for c, v in rows[header].items() if v == "学号"):
        name_col = chr(ord(col) + 1)
        for r in sorted(rows):
            if r <= header:
                continue
            sid, name = rows[r].get(col, ""), rows[r].get(name_col, "")
            if (
                re.fullmatch(r"[A-Za-z0-9_-]{%d,%d}" % (MIN_ID, MAX_ID), sid)
                and name
                and name != "姓名"
            ):
                pairs.append((sid, name))
    return pairs


def main(path, password):
    if len(password) < 10:
        sys.exit("初始密码至少 10 位。")
    z = zipfile.ZipFile(path)
    shared = []
    if "xl/sharedStrings.xml" in z.namelist():
        shared = [
            re.sub(r"<[^>]+>", "", si)
            for si in re.findall(r"<si>(.*?)</si>", z.read("xl/sharedStrings.xml").decode("utf8"), re.S)
        ]
    rels = z.read("xl/_rels/workbook.xml.rels").decode("utf8")
    targets = dict(re.findall(r'Id="([^"]+)"[^>]*Target="([^"]+)"', rels))
    sheets = re.findall(r'<sheet[^>]*name="([^"]*)"[^>]*r:id="([^"]+)"', z.read("xl/workbook.xml").decode("utf8"))
    merged, conflicts = {}, []
    for name, rid in sheets:
        pairs = sheet_pairs(z.read("xl/" + targets[rid].lstrip("/")).decode("utf8"), shared)
        if pairs:
            sys.stderr.write(f"{name}: {len(pairs)} 条\n")
        for sid, nm in pairs:
            if sid in merged and merged[sid] != nm:
                conflicts.append((sid, merged[sid], nm, name))
            merged[sid] = nm
    if conflicts:
        sys.stderr.write("姓名冲突（按后出现的表为准）：%s\n" % conflicts)
    if not merged:
        sys.exit("没有读到学号/姓名列。")
    # 有些工作表把“序号”列也带了“学号”表头（如考勤表）：按学号长度的众数过滤。
    lengths = {}
    for sid in merged:
        lengths[len(sid)] = lengths.get(len(sid), 0) + 1
    main_len = max(lengths, key=lengths.get)
    dropped = [sid for sid in merged if len(sid) != main_len]
    if dropped:
        sys.stderr.write(
            f"忽略 {len(dropped)} 条学号长度不是 {main_len} 位的行（可能是序号列）：{sorted(dropped)[:8]}\n"
        )
        for sid in dropped:
            merged.pop(sid)
    if not merged:
        sys.exit("过滤后没有可用学号。")
    sys.stderr.write(f"共 {len(merged)} 个学生账号，已输出 roster；请用完删除文件。\n")
    print("id\tname\tpassword")
    for sid in sorted(merged):
        print(f"{sid}\t{merged[sid]}\t{password}")


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    main(sys.argv[1], sys.argv[2])
