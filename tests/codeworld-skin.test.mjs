import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizeSkin, SKIN_MAX_BASE64 } from "../lib/codeworld/skin.mjs";
import { makeSkin } from "./skin-fixture.mjs";

test("私有皮肤接受规范小图并移除元数据，输出幂等",()=>{
  for(const color of [2,6]) {
    const input=makeSkin({color, metadata:true});
    const out=normalizeSkin(input);
    assert.notEqual(out,input);
    assert.equal(normalizeSkin(out),out);
    assert.equal(Buffer.from(out,"base64").includes(Buffer.from("synthetic")),false);
  }
});
test("拒绝非PNG、尺寸不符、动画、截断或不合法图片，不依赖文件扩展名",()=>{
  for(const png of ["", "not-image", makeSkin({size:64}), makeSkin({animated:true}), makeSkin({badFilter:true}), makeSkin({rawLength:100}), makeSkin({rawLength:70000}), "A".repeat(SKIN_MAX_BASE64+4), makeSkin().slice(0,-4)])
    assert.throws(()=>normalizeSkin(png),e=>e.status===400);
  const broken=Buffer.from(makeSkin(),"base64");broken[20]^=1;
  assert.throws(()=>normalizeSkin(broken.toString("base64")),e=>e.status===400);
});
