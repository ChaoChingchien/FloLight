// 在独立 Windows 桌面的 WebView2 内执行；通过 sessionStorage 维护跨页面阶段。
(async function qaMain() {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const goCall = async (channel, args) => {
    const raw = await window.go.main.Backend.Call(channel, JSON.stringify(args || []));
    return typeof raw === 'string' ? JSON.parse(raw) : raw;
  };
  const report = (name, data) => goCall('qa:report', [{ name, data }]);
  const getInfo = async () => (await goCall('qa:wininfo', [])).info;
  const getState = async () => (await window.floatdo.getState()).state;
  const approx = (a, b, tol) => Math.abs(Number(a) - Number(b)) <= tol;
  const wProp = (el) => (el ? getComputedStyle(el).getPropertyValue('--wails-draggable').trim() : null);

  // 用间谍拦截 Wails 的 "drag" 调用，验证 --wails-draggable 规则确实被 Wails 运行时识别，同时不真的进入模态拖动循环
  function probeWailsCSSDrag(el) {
    const orig = window.WailsInvoke;
    let dragCalls = 0;
    if (window.wails && window.wails.flags) {
      window.wails.flags.resizeEdge = undefined;
      window.wails.flags.shouldDrag = false;
    }
    window.WailsInvoke = function (msg) {
      if (msg === 'drag' || (typeof msg === 'string' && msg.indexOf('resize:') === 0)) {
        if (msg === 'drag') dragCalls++;
        return undefined;
      }
      return orig.apply(window, arguments);
    };
    try {
      el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, buttons: 1, button: 0, detail: 1, clientX: 120, clientY: 40, screenX: 240, screenY: 80 }));
      window.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, cancelable: true, buttons: 1, clientX: 130, clientY: 45, screenX: 250, screenY: 85 }));
      window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, buttons: 0, detail: 1, clientX: 130, clientY: 45 }));
    } finally {
      window.WailsInvoke = orig;
      if (window.wails && window.wails.flags) {
        window.wails.flags.resizeEdge = undefined;
        window.wails.flags.shouldDrag = false;
      }
    }
    return dragCalls > 0;
  }

  const phase = sessionStorage.getItem('__flolightQaPhase') || '0';
  try {
    if (phase === '0') {
      const st0 = await getState();
      if (st0.config.widget.collapsed) await window.floatdo.widgetCollapse(false);
      await sleep(500);

      const headerDragProps = {
        hd: wProp(document.querySelector('.hd')),
        brand: wProp(document.querySelector('.brand')),
        brandName: wProp(document.querySelector('.brand-name')),
      };
      const headerNoDragProps = {
        modeBtn: wProp(document.querySelector('.mode-btn')),
        btnSettings: wProp(document.getElementById('btnSettings')),
        btnCollapse: wProp(document.getElementById('btnCollapse')),
        btnSearch: wProp(document.getElementById('btnSearch')),
      };
      const pillDragProps = {
        pill: wProp(document.getElementById('pill')),
        pillText: wProp(document.querySelector('.pill-text')),
        btnExpand: wProp(document.getElementById('btnExpand')),
      };
      const cssDragPipeline = {
        brandNameFires: probeWailsCSSDrag(document.querySelector('.brand-name')),
        hdFires: probeWailsCSSDrag(document.querySelector('.hd')),
        btnCollapseFires: probeWailsCSSDrag(document.getElementById('btnCollapse')),
        modeBtnFires: probeWailsCSSDrag(document.querySelector('.mode-btn')),
        settingsBtnFires: probeWailsCSSDrag(document.getElementById('btnSettings')),
      };

      // 右下角手柄验收：① 网格 9 点 elementFromPoint 均在 grip 内（不被卡片圆角裁掉点击区）；
      // ② 即使残留错误方向的 resizeEdge（如 s-resize）与 shouldDrag=true，按下 grip 也必须走 Wails 原生 resize:se-resize 并清空残留状态
      const gripEl = document.getElementById('grip');
      const gr = gripEl.getBoundingClientRect();
      let hitCount = 0;
      for (const fx of [0.15, 0.5, 0.85]) {
        for (const fy of [0.15, 0.5, 0.85]) {
          const el = document.elementFromPoint(gr.left + gr.width * fx, gr.top + gr.height * fy);
          if (el === gripEl) hitCount++;
        }
      }
      const gripHitAllPoints = hitCount === 9;
      const gripWailsDrag = wProp(gripEl);
      let gripChannelOk = false;
      let gripInvokeMsgs = [];
      (function probeGripChannel() {
        const orig = window.WailsInvoke;
        const msgs = [];
        window.WailsInvoke = function (msg) {
          msgs.push(msg);
          return undefined;
        };
        try {
          if (window.wails && window.wails.flags) {
            window.wails.flags.resizeEdge = 's-resize';
            window.wails.flags.shouldDrag = true;
          }
          gripEl.dispatchEvent(new MouseEvent('mousedown', {
            bubbles: true, cancelable: true, button: 0, detail: 1, buttons: 1,
            clientX: gr.left + gr.width / 2, clientY: gr.top + gr.height / 2,
          }));
          gripInvokeMsgs = msgs;
          gripChannelOk = msgs.length === 1 && msgs[0] === 'resize:se-resize' &&
            (!window.wails || !window.wails.flags || (!window.wails.flags.resizeEdge && !window.wails.flags.shouldDrag));
        } finally {
          window.WailsInvoke = orig;
          if (window.wails && window.wails.flags) {
            window.wails.flags.resizeEdge = undefined;
            window.wails.flags.shouldDrag = false;
          }
          document.documentElement.style.cursor = '';
        }
      })();
      const gripResizeOk = gripHitAllPoints && gripChannelOk && gripWailsDrag !== 'drag';

      const info0 = await getInfo();
      const initDIP = { w: info0.winCfg.width, h: info0.winCfg.height };
      const scale = info0.scale;
      const cardRectBefore = document.querySelector('.card').getBoundingClientRect();

      // 10 次真实按钮收放循环 + 胶囊点击/拖动防误展开
      const cycles = [];
      let pillDragTest = null;
      let pillDragClickGuard = null;
      let pillVisualTopLeftUnchanged = null;
      let pillVisualTopLeftDelta = null;
      for (let i = 0; i < 10; i++) {
        if (i === 0 && window.wails && window.wails.flags) {
          // 真实场景：用户鼠标刚从窗口左边缘移开（Wails resizeEdge 残留），紧接着点收起按钮
          window.wails.flags.resizeEdge = 'w-resize';
        }
        document.getElementById('btnCollapse').click();
        await sleep(420);
        const ci = await getInfo();
        const cState = await getState();
        const expPW = Math.round(224 * scale);
        const expPH = Math.round(68 * scale);
        const rec = {
          i,
          collapsedFlag: cState.config.widget.collapsed === true,
          bodyClass: document.body.classList.contains('collapsed'),
          wPx: ci.wPx,
          hPx: ci.hPx,
          expPW,
          expPH,
          pillSizeOK: approx(ci.wPx, expPW, 4) && approx(ci.hPx, expPH, 4),
          edgeResizeOff: window.wails.flags.enableResize === false,
        };
        if (i === 0) {
          // 可见胶囊左上角在屏幕上的物理坐标 vs 收起前可见卡片左上角（都是 10 CSS px 内缩），必须零偏移
          const pr0 = document.getElementById('pill').getBoundingClientRect();
          const pillVisXPx = ci.x + pr0.left * scale;
          const pillVisYPx = ci.y + pr0.top * scale;
          const cardVisXPx = info0.x + cardRectBefore.left * scale;
          const cardVisYPx = info0.y + cardRectBefore.top * scale;
          pillVisualTopLeftDelta = { dxPx: pillVisXPx - cardVisXPx, dyPx: pillVisYPx - cardVisYPx };
          pillVisualTopLeftUnchanged = approx(pillVisXPx, cardVisXPx, 2.5) && approx(pillVisYPx, cardVisYPx, 2.5);
          rec.resizeEdgeCleared = !window.wails || !window.wails.flags || !window.wails.flags.resizeEdge;
          pillDragTest = probeWailsCSSDrag(document.querySelector('.pill-text'));
          // 模拟按下后大幅拖动再松开合成 click，绝不应展开
          const pill = document.getElementById('pill');
          pill.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, screenX: 600, screenY: 500, clientX: 40, clientY: 20 }));
          window.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, screenX: 900, screenY: 560, clientX: 340, clientY: 80 }));
          window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 0, screenX: 900, screenY: 560, clientX: 340, clientY: 80 }));
          pill.dispatchEvent(new MouseEvent('click', { bubbles: true, button: 0, screenX: 900, screenY: 560, clientX: 340, clientY: 80 }));
          await sleep(300);
          pillDragClickGuard = (await getState()).config.widget.collapsed === true;
        }
        if (i % 2 === 0) {
          document.getElementById('btnExpand').click();
        } else {
          // 模拟完整 pointerdown -> pointerup -> click（同一屏幕坐标）测试胶囊主体点击展开
          const pillEl = document.getElementById('pill');
          const pr = pillEl.getBoundingClientRect();
          const cx = pr.left + pr.width / 2, cy = pr.top + pr.height / 2;
          const sx = window.screenX + cx, sy = window.screenY + cy;
          pillEl.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, screenX: sx, screenY: sy, clientX: cx, clientY: cy }));
          pillEl.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 0, screenX: sx, screenY: sy, clientX: cx, clientY: cy }));
          pillEl.dispatchEvent(new MouseEvent('click', { bubbles: true, button: 0, screenX: sx, screenY: sy, clientX: cx, clientY: cy }));
        }
        await sleep(420);
        const ei = await getInfo();
        const eState = await getState();
        rec.expandedBack = eState.config.widget.collapsed === false && !document.body.classList.contains('collapsed');
        rec.expandedW = ei.winCfg.width;
        rec.expandedH = ei.winCfg.height;
        rec.expandedPxW = ei.wPx;
        rec.expandedPxH = ei.hPx;
        rec.sizeRestored = approx(ei.wPx, Math.round(initDIP.w * scale), 5) && approx(ei.hPx, Math.round(initDIP.h * scale), 5);
        cycles.push(rec);
      }

      // 原生窗口移动与尺寸变化后（不经前端 drag 事件）由 geomTracker 持久化到 config
      const midInfo = await getInfo();
      const targetXPx = midInfo.x + 140;
      const targetYPx = midInfo.y + 90;
      const targetWDIP = midInfo.wDIP + 48;
      const targetHDIP = midInfo.hDIP + 32;
      await goCall('qa:setwin', [{ xPx: targetXPx, yPx: targetYPx, wPx: Math.round(targetWDIP * scale), hPx: Math.round(targetHDIP * scale) }]);
      await sleep(2200);
      const afterMoveState = await getState();
      const mw = afterMoveState.config.window;
      const trackerSaved = approx(mw.x, targetXPx, 4) && approx(mw.y, targetYPx, 4) && approx(mw.width, targetWDIP, 4) && approx(mw.height, targetHDIP, 4);
      const expectedAfterMove = { x: targetXPx, y: targetYPx, w: mw.width, h: mw.height, scale };

      // 再测试一次原生拖到别处然后打开设置：设置期间 tracker 不得覆盖 cfg.x/y
      await goCall('qa:setwin', [{ xPx: targetXPx + 50, yPx: targetYPx + 30, wPx: Math.round(targetWDIP * scale), hPx: Math.round(targetHDIP * scale) }]);
      await sleep(2000);
      const mw2 = (await getState()).config.window;
      const preSettingsExpected = { x: mw2.x, y: mw2.y, w: mw2.width, h: mw2.height, scale };
      sessionStorage.setItem('__qaExpectedBounds', JSON.stringify(preSettingsExpected));
      sessionStorage.setItem('__flolightQaPhase', '1');
      await report('phase0', {
        ok: true,
        headerDragProps, headerNoDragProps, pillDragProps, cssDragPipeline,
        gripResizeOk, gripHitAllPoints, gripChannelOk, gripInvokeMsgs, gripWailsDrag,
        pillVisualTopLeftUnchanged, pillVisualTopLeftDelta,
        pillDragTest, pillDragClickGuard, cycles, trackerSaved, expectedAfterMove, preSettingsExpected,
        dpiScale: scale,
        allCollapseSizeOK: cycles.every((c) => c.pillSizeOK && c.collapsedFlag && c.bodyClass),
        resizeEdgeClearedOnCollapse: cycles[0] && cycles[0].resizeEdgeCleared,
        allExpandOK: cycles.every((c) => c.expandedBack && c.sizeRestored),
        noCycleDrift: cycles.every((c) => approx(c.expandedW, initDIP.w, 2) && approx(c.expandedH, initDIP.h, 2)),
        collapsedEdgeResizeDisabled: cycles.every((c) => c.edgeResizeOff),
      });
      document.getElementById('btnSettings').click();
      return;
    }

    if (phase === '1') {
      await sleep(700);
      const info = await getInfo();
      const st = await getState();
      const work = info.work;
      const workCx = work.left + (work.right - work.left) / 2;
      const workCy = work.top + (work.bottom - work.top) / 2;
      const cx = info.x + info.wPx / 2;
      const cy = info.y + info.hPx / 2;
      const centerErrX = Math.abs(cx - workCx);
      const centerErrY = Math.abs(cy - workCy);
      const data = {
        path: location.pathname,
        brand: (document.querySelector('.brand-text b') || {}).textContent,
        hasBackBtn: !!document.getElementById('liteBtnBackWidget'),
        hasHideBtn: !!document.getElementById('liteBtnHideSettings'),
        topbarDrag: wProp(document.querySelector('.topbar')),
        backBtnNoDrag: wProp(document.getElementById('liteBtnBackWidget')),
        navItemDrag: wProp(document.querySelector('.nav-item')),
        wPx: info.wPx, hPx: info.hPx, wDIP: info.wDIP, hDIP: info.hDIP, scale: info.scale,
        expectedPxW: Math.round(info.wDIP * info.scale),
        expectedPxH: Math.round(info.hDIP * info.scale),
        sizePxMatchesDIP: approx(info.wPx, info.wDIP * info.scale, 4) && approx(info.hPx, info.hDIP * info.scale, 4),
        centerErrX, centerErrY,
        settingsCenteredInWorkArea: centerErrX <= 24 && centerErrY <= 24,
        stateLoaded: !!st && Array.isArray(st.moduleList),
      };
      data.ok = data.brand === '浮光' && data.hasBackBtn && data.hasHideBtn && data.topbarDrag === 'drag' &&
        data.backBtnNoDrag === 'no-drag' && data.navItemDrag !== 'drag' && data.sizePxMatchesDIP && data.settingsCenteredInWorkArea;
      await report('phase1', data);
      sessionStorage.setItem('__flolightQaPhase', '2');
      document.getElementById('liteBtnBackWidget').click();
      return;
    }

    if (phase === '2') {
      await sleep(900);
      const st = await getState();
      const info = await getInfo();
      const exp = JSON.parse(sessionStorage.getItem('__qaExpectedBounds') || '{}');
      const scale = info.scale;
      const data = {
        collapsed: st.config.widget.collapsed,
        winCfgX: st.config.window.x, winCfgY: st.config.window.y,
        winCfgW: st.config.window.width, winCfgH: st.config.window.height,
        settingsOpenFlag: st.config.window.settingsOpen || false,
        posRestoredNotSettingsCenter: approx(st.config.window.x, exp.x, 5) && approx(st.config.window.y, exp.y, 5),
        sizeRestored: approx(st.config.window.width, exp.w, 4) && approx(st.config.window.height, exp.h, 4),
        pxSizeMatchesDIP: approx(info.wPx, Math.round(st.config.window.width * scale), 5) &&
          approx(info.hPx, Math.round(st.config.window.height * scale), 5),
        edgeResizeRestored: window.wails.flags.enableResize === true,
        hdDragAfterNavigation: wProp(document.querySelector('.hd')),
        alwaysOnTopCfg: st.config.alwaysOnTop,
      };
      data.ok = !data.collapsed && !data.settingsOpenFlag && data.posRestoredNotSettingsCenter &&
        data.sizeRestored && data.pxSizeMatchesDIP && data.edgeResizeRestored && data.hdDragAfterNavigation === 'drag';
      await report('phase2', data);

      // 团队一级视图 E2E：真实点击切换 -> 内联开启独立共享文件夹 -> 发布派发 -> 模块关闭插拔 -> 同事派活 -> 勾选完成并写回执
      let teamData = { ok: false };
      try {
        const tmpRes = await goCall('qa:tempdir', []);
        const teamDir = tmpRes.dir;
        const teamModeBtn = document.querySelector('.mode-btn[data-mode="team"]');
        const btnInitiallyVisible = !!teamModeBtn && !teamModeBtn.hidden;
        teamModeBtn.click();
        await sleep(450);
        const switchedToTeam = document.body.classList.contains('view-team') && !!document.getElementById('teamView');
        const setupShown = !!document.getElementById('tmSetup');
        const pathFooterHidden = getComputedStyle(document.querySelector('.ft')).display === 'none';

        const nameInp = document.querySelector('[data-tkey="setup-name"]');
        nameInp.value = 'QA测试员';
        nameInp.dispatchEvent(new Event('input', { bubbles: true }));
        const provSel = document.querySelector('[data-tkey="setup-provider"]');
        provSel.value = 'folder';
        provSel.dispatchEvent(new Event('change', { bubbles: true }));
        await sleep(180);
        const pathInp = document.querySelector('[data-tkey="setup-path"]');
        pathInp.value = teamDir;
        pathInp.dispatchEvent(new Event('input', { bubbles: true }));
        document.getElementById('tmBtnSetupSave').click();
        await sleep(1800);
        const stAfterSetup = await getState();
        const setupSaved = stAfterSetup.team.enabled === true && stAfterSetup.team.myName === 'QA测试员' && stAfterSetup.team.teamProvider === 'folder';
        const composerShown = !!document.getElementById('tmComposer');

        const asgInp = document.querySelector('[data-tkey="dp-assignee"]');
        asgInp.value = 'QA同事A';
        asgInp.dispatchEvent(new Event('input', { bubbles: true }));
        const titleInp = document.querySelector('[data-tkey="dp-title"]');
        titleInp.value = 'QA 独立桌面团队派发测试任务';
        titleInp.dispatchEvent(new Event('input', { bubbles: true }));
        const notesInp = document.querySelector('[data-tkey="dp-notes"]');
        notesInp.value = 'E2E 备注字段';
        notesInp.dispatchEvent(new Event('input', { bubbles: true }));
        document.getElementById('tmBtnDispatch').click();
        await sleep(1800);
        const stAfterAdd = await getState();
        const myDisp = (stAfterAdd.team.dispatches || []).find((d) => d.title === 'QA 独立桌面团队派发测试任务');
        const byMeVisible = Array.from(document.querySelectorAll('.tm-card-title')).some((el) => el.textContent === 'QA 独立桌面团队派发测试任务');
        const teamFileHasMine = await goCall('qa:readteam', [{ dir: teamDir }]).then((r) => {
          const list = (r.snapshot && r.snapshot.dispatches) || [];
          return list.some((d) => d.title === 'QA 独立桌面团队派发测试任务' && d.from === 'QA测试员');
        });

        // 模拟同事反向派活给我
        await goCall('qa:seedincoming', [{ dir: teamDir, title: 'QA 同事派给我的任务', assignee: 'QA测试员', from: 'QA同事A' }]);
        await window.floatdo.team.sync();
        await sleep(700);
        document.querySelector('[data-ttab="toMe"]').click();
        await sleep(300);
        const cards = Array.from(document.querySelectorAll('.tm-card'));
        const incomingCard = cards.find((c) => {
          const t = c.querySelector('.tm-card-title');
          return t && t.textContent === 'QA 同事派给我的任务';
        });
        const incomingShown = !!incomingCard;
        if (incomingCard) incomingCard.querySelector('.tm-check').click();
        await sleep(1800);
        const receiptSynced = await goCall('qa:readteam', [{ dir: teamDir }]).then((r) => {
          const list = (r.snapshot && r.snapshot.dispatches) || [];
          return list.some((d) => d.title === 'QA 同事派给我的任务' && d.status === 'done' && d.doneAt);
        });

        // 模块插拔：关掉 team 模块，团队按钮隐藏且自动退回待办视图
        await window.floatdo.configSet('modules.team', false);
        await sleep(350);
        const teamBtnHiddenOff = teamModeBtn.hidden === true && !document.body.classList.contains('view-team');
        await window.floatdo.configSet('modules.team', true);
        await sleep(300);
        const teamBtnBackOn = teamModeBtn.hidden === false;

        teamData = {
          ok: btnInitiallyVisible && switchedToTeam && setupShown && pathFooterHidden && setupSaved && composerShown &&
            !!myDisp && myDisp.notes === 'E2E 备注字段' && byMeVisible && teamFileHasMine &&
            incomingShown && receiptSynced && teamBtnHiddenOff && teamBtnBackOn,
          btnInitiallyVisible, switchedToTeam, setupShown, pathFooterHidden, setupSaved, composerShown,
          myDispCreated: !!myDisp, notesSaved: myDisp && myDisp.notes === 'E2E 备注字段', byMeVisible, teamFileHasMine,
          incomingShown, receiptSynced, teamBtnHiddenOff, teamBtnBackOn,
        };
      } catch (teamErr) {
        teamData = { ok: false, error: String((teamErr && teamErr.stack) || teamErr) };
      }
      await report('team-check', teamData);

      // 收起胶囊供独立桌面截图与透明像素采样
      document.getElementById('btnCollapse').click();
      await sleep(700);
      const ci = await getInfo();
      const borderAttr = ci.borderColor;
      const backdropAttr = ci.backdrop;
      await report('collapsed-final', {
        hwnd: ci.hwnd,
        collapsed: ci.collapsed,
        wPx: ci.wPx, hPx: ci.hPx,
        expectedPxW: Math.round(224 * scale), expectedPxH: Math.round(68 * scale),
        sizeExact: approx(ci.wPx, 224 * scale, 4) && approx(ci.hPx, 68 * scale, 4),
        borderColorAttrHex: '0x' + (borderAttr >>> 0).toString(16),
        borderColorNone: (borderAttr >>> 0) === 0xfffffffe,
        backdropAttr: backdropAttr,
        backdropNone: backdropAttr === 1,
        styleHex: '0x' + (ci.style >>> 0).toString(16),
        noCaptionStyle: ((ci.style >>> 0) & 0x00c00000) === 0,
        ncLeft: ci.ncLeft, ncTop: ci.ncTop, ncRight: ci.ncRight, ncBottom: ci.ncBottom,
        nonClientFrameGone: ci.ncLeft === 0 && ci.ncTop === 0 && ci.ncRight === 0 && ci.ncBottom <= 2,
      });
      sessionStorage.setItem('__flolightQaPhase', 'done');
      return;
    }
  } catch (err) {
    await report('qa-error-' + phase, { phase, error: String((err && err.stack) || err) });
  }
})();
