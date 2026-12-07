import assert from "node:assert/strict";
import { Solar } from "lunar-typescript";
import {
  buildMonthGrid,
  formatByOutputMode,
  getGanZhiDateInfo,
  getYearJieDays,
  parseSolarDateString,
} from "../src/ganzhi";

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

  console.log("\n🎉 全部干支历法测试 100% 通过！");
}

runTests();
