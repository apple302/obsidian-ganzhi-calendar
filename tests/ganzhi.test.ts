import assert from "node:assert/strict";
import { EditorSelection, EditorState } from "@codemirror/state";
import { Solar } from "lunar-typescript";
import { createGanZhiEditorExtension } from "../src/editorDecoration";
import {
  DI_ZHI,
  TIAN_GAN,
  buildMonthGrid,
  formatByOutputMode,
  getGanZhiDateInfo,
  getYearJieDays,
  parseSolarDateString,
} from "../src/ganzhi";
import {
  GANZHI_WUXING_MAP,
  attachGanZhiLayoutMarker,
  extractGanZhiLayoutMarker,
  findGanZhiDateCharSpans,
  findGanZhiDateMatches,
  formatGanZhiWithWuXingNote,
  getCharWuXing,
  isPureGanZhiValue,
  isValidJiaZi,
  resolveEffectiveGanZhiLayout,
  splitValidGanZhiPillars,
  stripGanZhiMarkers,
} from "../src/wuxing";
import { compareSemver, normalizeVersionTag } from "../src/semver";

function runTests(): void {
  console.log("▶ 开始执行干支历法核心与边界单元测试...\n");

  // 1. 验证用户 Demo 基准日：2026-12-07（大雪当天，民俗农历十月廿九，节气干支必须入庚子月）
  const demoDay = getGanZhiDateInfo(2026, 12, 7);
  assert.equal(demoDay.solarString, "2026-12-07");
  assert.equal(demoDay.yearGanZhi, "丙午");
  assert.equal(demoDay.monthGanZhi, "庚子");
  assert.equal(demoDay.dayGanZhi, "乙卯");
  assert.equal(demoDay.ganzhiString, "丙午-庚子-乙卯");
  assert.equal(demoDay.jieQi, "大雪");
  assert.equal(demoDay.isJieBoundary, true);
  assert.equal(formatByOutputMode(demoDay, "solar"), "2026-12-07");
  assert.equal(formatByOutputMode(demoDay, "ganzhi"), "丙午-庚子-乙卯");
  console.log("  ✔ [通过] 2026-12-07（大雪交节日）：2026-12-07 / 丙午-庚子-乙卯");

  // 2. 验证大雪前一天：2026-12-06（仍属己亥月）
  const beforeDaXue = getGanZhiDateInfo(2026, 12, 6);
  assert.equal(beforeDaXue.ganzhiString, "丙午-己亥-甲寅");
  assert.equal(beforeDaXue.isJieBoundary, false);
  console.log("  ✔ [通过] 2026-12-06（大雪前一日）：丙午-己亥-甲寅");

  // 3. 验证立春换年与换月边界：2026-02-03 vs 2026-02-04（立春）
  const beforeLiChun = getGanZhiDateInfo(2026, 2, 3);
  assert.equal(beforeLiChun.yearGanZhi, "乙巳");
  assert.equal(beforeLiChun.monthGanZhi, "己丑");
  const onLiChun = getGanZhiDateInfo(2026, 2, 4);
  assert.equal(onLiChun.jieQi, "立春");
  assert.equal(onLiChun.isJieBoundary, true);
  assert.equal(onLiChun.yearGanZhi, "丙午");
  assert.equal(onLiChun.monthGanZhi, "庚寅");
  console.log(
    `  ✔ [通过] 2026 立春换年换月边界：02-03(${beforeLiChun.ganzhiString}) -> 02-04(${onLiChun.ganzhiString})`
  );

  // 4. 验证公历跨年元旦与小寒边界（2027-01-01 ~ 2027-01-05 小寒）
  const jan1_2027 = getGanZhiDateInfo(2027, 1, 1);
  assert.equal(jan1_2027.yearGanZhi, "丙午", "元旦在立春前，年柱仍为丙午");
  assert.equal(jan1_2027.monthGanZhi, "庚子", "小寒前，月柱仍为庚子");

  const xiaoHanDay2027 = getYearJieDays(2027)[0]; // 2027年1月小寒日
  const beforeXiaoHan2027 = getGanZhiDateInfo(2027, 1, xiaoHanDay2027 - 1);
  const onXiaoHan2027 = getGanZhiDateInfo(2027, 1, xiaoHanDay2027);
  assert.equal(beforeXiaoHan2027.monthGanZhi, "庚子");
  assert.equal(onXiaoHan2027.yearGanZhi, "丙午", "小寒仍在立春前，年柱保持丙午");
  assert.equal(onXiaoHan2027.monthGanZhi, "辛丑", "小寒当天立即切换为辛丑月");
  console.log(
    `  ✔ [通过] 2027 元旦与小寒边界：01-01(${jan1_2027.ganzhiString}) -> 小寒日01-0${xiaoHanDay2027}(${onXiaoHan2027.ganzhiString})`
  );

  // 5. 全量验证 1900 ~ 2099（整整 200 年、2400 个节气交节边界）及“夜间晚交节（22:00~23:59）”场景
  let lateNightJieCount = 0;
  for (let y = 1900; y <= 2099; y++) {
    const jieDays = getYearJieDays(y);
    assert.equal(jieDays.length, 12);
    for (let m = 1; m <= 12; m++) {
      const d = jieDays[m - 1];
      const infoOnJie = getGanZhiDateInfo(y, m, d);
      const infoPrev = getGanZhiDateInfo(y, m, d - 1);
      assert.equal(infoOnJie.isJieBoundary, true);
      assert.notEqual(
        infoOnJie.monthGanZhi,
        infoPrev.monthGanZhi,
        `${y}-${m}-${d} 交节当天必须切换新月柱`
      );
      if (m === 2) {
        assert.notEqual(
          infoOnJie.yearGanZhi,
          infoPrev.yearGanZhi,
          `${y}-${m}-${d} 立春当天必须切换新年柱`
        );
      } else {
        assert.equal(
          infoOnJie.yearGanZhi,
          infoPrev.yearGanZhi,
          `${y}-${m}-${d} 非立春交节日年柱应保持不变`
        );
      }

      // 检查是否存在 22:00 之后交节的样本
      const table = Solar.fromYmd(y, m, d).getLunar().getJieQiTable();
      const exactSolar = table[infoOnJie.jieQi];
      if (exactSolar && exactSolar.getYear() === y && exactSolar.getHour() >= 22) {
        lateNightJieCount++;
      }
    }
  }
  const endOf2099 = getGanZhiDateInfo(2099, 12, 31);
  assert.equal(endOf2099.solarString, "2099-12-31");
  assert.match(endOf2099.ganzhiString, /^[甲乙丙丁戊己庚辛壬癸][子丑寅卯辰巳午未申酉戌亥]-[甲乙丙丁戊己庚辛壬癸][子丑寅卯辰巳午未申酉戌亥]-[甲乙丙丁戊己庚辛壬癸][子丑寅卯辰巳午未申酉戌亥]$/);
  assert.ok(lateNightJieCount > 0, "测试区间应覆盖到至少一个 22:00 之后晚交节的节气日");
  console.log(
    `  ✔ [通过] 1900~2099 共 2400 个节气边界全量校验通过（含 ${lateNightJieCount} 个深夜 22:00 后交节样本，2099-12-31=${endOf2099.ganzhiString}）`
  );

  // 6. 验证日历网格与日期解析工具
  const grid = buildMonthGrid(2026, 12, 1);
  assert.equal(grid.length, 42);
  const cellDec7 = grid.find((c) => c.info.solarString === "2026-12-07");
  assert.ok(cellDec7 && cellDec7.isCurrentMonth);
  assert.equal(cellDec7.info.ganzhiString, "丙午-庚子-乙卯");

  assert.deepEqual(parseSolarDateString("2026/12/07"), { year: 2026, month: 12, day: 7 });
  assert.deepEqual(parseSolarDateString("2026-12-07"), { year: 2026, month: 12, day: 7 });
  assert.equal(parseSolarDateString("丙午-庚子-乙卯"), null);
  console.log("  ✔ [通过] 42 格月历矩阵构建与公历字符串解析测试通过");

  // 7. 验证十天干 + 十二地支共 22 字五行归属与干支日期识别
  assert.equal(Object.keys(GANZHI_WUXING_MAP).length, 22);
  for (const g of TIAN_GAN) {
    assert.ok(getCharWuXing(g), `天干 ${g} 必须有五行映射`);
  }
  for (const z of DI_ZHI) {
    assert.ok(getCharWuXing(z), `地支 ${z} 必须有五行映射`);
  }
  // 逐类精确核对：木(甲乙寅卯)、火(丙丁巳午)、土(戊己辰戌丑未)、金(庚辛申酉)、水(壬癸亥子)
  for (const ch of ["甲", "乙", "寅", "卯"]) assert.equal(getCharWuXing(ch), "wood");
  for (const ch of ["丙", "丁", "巳", "午"]) assert.equal(getCharWuXing(ch), "fire");
  for (const ch of ["戊", "己", "辰", "戌", "丑", "未"]) assert.equal(getCharWuXing(ch), "earth");
  for (const ch of ["庚", "辛", "申", "酉"]) assert.equal(getCharWuXing(ch), "metal");
  for (const ch of ["壬", "癸", "亥", "子"]) assert.equal(getCharWuXing(ch), "water");

  assert.equal(isValidJiaZi("甲子"), true);
  assert.equal(isValidJiaZi("丙午"), true);
  assert.equal(isValidJiaZi("甲丑"), false, "阳干配阴支不属于六十甲子");
  assert.equal(isPureGanZhiValue("丙午-庚子-乙卯"), true);
  assert.equal(isPureGanZhiValue("丙午"), true);
  assert.equal(isPureGanZhiValue("未来孩子"), false, "普通中文词语绝不能误判为干支");

  assert.equal(
    formatGanZhiWithWuXingNote("丙午-庚子-乙卯"),
    "丙(火)午(火)-庚(金)子(水)-乙(木)卯(木)"
  );

  const sampleBody = "今日记录：丙午-庚子-乙卯，未来可期，甲丑-庚子-乙卯不合法不应匹配。";
  const spans = findGanZhiDateCharSpans(sampleBody, "-");
  assert.equal(spans.length, 6, "只应匹配合法的 丙午-庚子-乙卯 共 6 个干支字");
  assert.deepEqual(
    spans.map((s) => `${s.char}:${s.wuxing}`),
    ["丙:fire", "午:fire", "庚:metal", "子:water", "乙:wood", "卯:wood"]
  );

  // 8. 验证竖版三柱从左向右拆分与正文定位
  assert.deepEqual(splitValidGanZhiPillars("丙午-己亥-辛亥"), ["丙午", "己亥", "辛亥"]);
  assert.deepEqual(splitValidGanZhiPillars("丙午"), ["丙午"]);
  assert.equal(splitValidGanZhiPillars("2026-12-07"), null);

  const dateLineMatches = findGanZhiDateMatches("日期：丙午-庚子-辛酉", "-");
  assert.equal(dateLineMatches.length, 1);
  assert.deepEqual(dateLineMatches[0].pillars, ["丙午", "庚子", "辛酉"]);
  assert.equal(dateLineMatches[0].raw, "丙午-庚子-辛酉");
  assert.equal(dateLineMatches[0].markerLayout, null);

  // 9. 验证「单次独立生效（同篇笔记横竖并存）」与「全局实时联动」双模式解析
  const hMarked = attachGanZhiLayoutMarker("丙午-庚子-辛酉", "horizontal");
  const vMarked = attachGanZhiLayoutMarker("丙午-己亥-辛亥", "vertical");
  assert.equal(stripGanZhiMarkers(hMarked), "丙午-庚子-辛酉");
  assert.equal(stripGanZhiMarkers(vMarked), "丙午-己亥-辛亥");
  assert.equal(extractGanZhiLayoutMarker(hMarked), "horizontal");
  assert.equal(extractGanZhiLayoutMarker(vMarked), "vertical");
  assert.deepEqual(splitValidGanZhiPillars(hMarked), ["丙午", "庚子", "辛酉"]);

  const mixedDoc = `第一处横排：${hMarked}；第二处竖排：${vMarked}；第三处历史无标记：丙午-庚子-乙卯。`;
  const mixedMatches = findGanZhiDateMatches(mixedDoc, "-");
  assert.equal(mixedMatches.length, 3);
  // 单次独立生效模式下：第一处=横向，第二处=竖向，第三处(无标记)=默认竖向
  assert.deepEqual(
    mixedMatches.map((m) =>
      resolveEffectiveGanZhiLayout(m.markerLayout, "per-insert", "vertical")
    ),
    ["horizontal", "vertical", "vertical"]
  );
  // 全局实时联动模式下：统一随全局方向切换为横向或竖向
  assert.deepEqual(
    mixedMatches.map((m) =>
      resolveEffectiveGanZhiLayout(m.markerLayout, "global", "horizontal")
    ),
    ["horizontal", "horizontal", "horizontal"]
  );
  assert.deepEqual(
    mixedMatches.map((m) =>
      resolveEffectiveGanZhiLayout(m.markerLayout, "global", "vertical")
    ),
    ["vertical", "vertical", "vertical"]
  );
  console.log("  ✔ [通过] 22 字干支五行归属、同篇横竖独立混排与全局实时联动双模式测试通过");

  // 10. 验证自动更新版本号对比逻辑
  assert.equal(compareSemver("1.3.0", "1.2.1"), 1);
  assert.equal(compareSemver("v1.3.0", "1.3.0"), 0);
  assert.equal(compareSemver("1.2.1", "1.2.2"), -1);
  assert.equal(compareSemver("1.10.0", "1.2.9"), 1);
  assert.equal(normalizeVersionTag("v1.3.0"), "1.3.0");
  console.log("  ✔ [通过] GitHub 自动更新语义化版本号对比测试通过");

  // 11. 在零宽标记的前后换行，横竖混排应保持原来的方向。
  const ganZhiEditor = createGanZhiEditorExtension(() => ({
    colorEnabled: true,
    scopeMode: "per-insert",
    globalLayout: "vertical",
    separator: "·",
  }));
  for (const [first, second] of [[hMarked, vMarked], [vMarked, hMarked]]) {
    for (const anchor of [first.length - 1, first.length]) {
      const editor = EditorState.create({
        doc: `${first}\n${second}`,
        selection: { anchor },
        extensions: ganZhiEditor,
      });
      const enter = editor.update(editor.replaceSelection("\n"), { userEvent: "input" });
      assert.equal(enter.newDoc.toString(), `${first}\n\n${second}`);
      assert.equal(enter.newSelection.main.head, first.length + 1);

      const undo = enter.state.update({
        changes: enter.changes.invert(editor.doc),
        selection: editor.selection,
        userEvent: "undo",
      });
      assert.equal(undo.newDoc.toString(), editor.doc.toString());
      assert.equal(undo.newSelection.main.head, anchor);
    }
  }

  const listLine = `- ${hMarked.replace(/-/g, "·")}`;
  const plainLine = "普通文本\u200C";
  const multiCursorEditor = EditorState.create({
    doc: `${listLine}\n${plainLine}`,
    selection: EditorSelection.create([
      EditorSelection.cursor(listLine.length - 1),
      EditorSelection.cursor(listLine.length + plainLine.length),
    ]),
    extensions: [ganZhiEditor, EditorState.allowMultipleSelections.of(true)],
  });
  const continuedList = multiCursorEditor.update(multiCursorEditor.replaceSelection("\n- "), { userEvent: "input" });
  assert.equal(continuedList.newDoc.toString(), `${listLine}\n- \n普通文本\n- \u200C`);
  assert.deepEqual(continuedList.newSelection.ranges.map((range) => range.head), [
    listLine.length + 3,
    continuedList.newDoc.length - 1,
  ]);
  console.log("  ✔ [通过] 干支行尾换行、撤销及多光标编辑保留原有方向标记");

  console.log("\n🎉 全部干支历法与五行着色测试 100% 通过！");
}

runTests();
