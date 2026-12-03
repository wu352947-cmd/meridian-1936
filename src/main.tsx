import './styles/tokens.css';
import './ui/styles/overlay.css';
import './ui/styles/dossier.css';
import './ui/styles/dossierTray.css';
import './ui/styles/hudTop.css';
import './ui/styles/hudDock.css';
import './ui/styles/industryDrawer.css';
import './ui/styles/weaponsChronicle.css';
import './ui/styles/governanceDrawer.css';
import './ui/styles/techBlueprint.css';
import './ui/styles/techBlueprintNodes.css';
import './ui/styles/armyDrawer.css';
import './ui/styles/armyOob.css';
import './ui/styles/armyEditor.css';
import './ui/styles/armyEditorSheet.css';
import './ui/styles/armyOrders.css';
import './ui/styles/armyCards.css';
import './ui/styles/battleReport.css';
import './ui/styles/logistics.css';
import './ui/styles/directiveTree.css';
import './ui/styles/directiveTreeCards.css';
import './ui/styles/dispatchEvent.css';
import './ui/styles/diplomacyDrawer.css';
import './ui/styles/diplomacyModals.css';

import { render } from 'preact';
import { loadMeridianFonts } from './assets/loadFonts';
import { parseUrlHarness } from './debug/urlHarness';
import { loadEurope1936Map } from './render/loadMapData';
import { MapStage } from './render/MapStage';
import { isPlayableTag } from './sim/data/nations1936';
import { getRegionDef } from './sim/data/regions1936';
import type { MapMode } from './types/map';
import { AppShell } from './ui/AppShell';
import {
  buildOrderAccessContext,
  buildRoutePreview,
  classifyOrderTarget,
  computeNeighborOrderHighlights,
} from './ui/combatOrderHelper';
import {
  computeGroupCentroid,
  planMergeBrigades,
  planSplitBrigades,
  recallControlGroup,
  resolveDivisionClickSelection,
  saveControlGroup,
  selectSameTypeInProvince,
} from './ui/selectionGroupHelper';
import {
  cameraSig,
  hoveredProvSig,
  loadErrorSig,
  mapCountsSig,
  mapModeSig,
  mapOverlayBoxesSig,
  mapReadySig,
  selectedProvSig,
  showCreditsSig,
} from './ui/mapStore';
import { SimClient } from './ui/store/SimClient';
import {
  activeDrawerSig,
  applyWorldSnapshot,
  armySubTabSig,
  autotestModeSig,
  breakoutTargetingSig,
  chronicleEqSig,
  colorblindModeSig,
  controlGroupsSig,
  directiveModalOpenSig,
  editorSelectedTemplateIdSig,
  editorTargetDivisionIdSig,
  hoverAttackProvIdSig,
  hoverDiploActionSig,
  hoverOptionIdxSig,
  industrySubTabSig,
  orderToolModeSig,
  perfBadgeEnabledSig,
  renderPerfSig,
  routePendingTargetSig,
  routeWaypointsSig,
  screenModeSig,
  selectedArmyGroupIdSig,
  selectedArmyIdSig,
  selectedBattleProvIdSig,
  selectedBrigadeIdsSig,
  selectedCountrySig,
  selectedDiploTargetSig,
  simArmySig,
  simCombatSig,
  simDiplomacySig,
  simIndustrySig,
  simLogisticsSig,
  simPerfSig,
  simPlayerTagSig,
  simSeedSig,
  simSupplyByProvSig,
  simTerritorySig,
  simTickSig,
  simWarPreviewSig,
  stressPresetActiveSig,
  tickerExpandedSig,
  type AppActions,
} from './ui/store/simStore';

async function bootstrap(): Promise<void> {
  const harness = parseUrlHarness();
  const initialTag = isPlayableTag(harness.country) ? harness.country : 'GER';
  let stage: MapStage | null = null;
  let sim: SimClient | null = null;

  autotestModeSig.value = harness.autotest;
  colorblindModeSig.value = harness.colorblind;
  perfBadgeEnabledSig.value = harness.perf;
  stressPresetActiveSig.value = harness.stress;
  screenModeSig.value = harness.screen;
  selectedCountrySig.value = initialTag;
  simSeedSig.value = harness.seed;
  if (harness.panel === 'directives') {
    directiveModalOpenSig.value = true;
    activeDrawerSig.value = null;
  } else {
    directiveModalOpenSig.value = false;
    activeDrawerSig.value = harness.panel;
  }
  hoverOptionIdxSig.value = harness.hoverOption;
  hoverDiploActionSig.value = harness.hoverDiploAction;
  if (harness.diploTarget) selectedDiploTargetSig.value = harness.diploTarget;
  if (harness.subtab) industrySubTabSig.value = harness.subtab;
  if (harness.chronicleEq) chronicleEqSig.value = harness.chronicleEq;
  if (harness.armySubtab) armySubTabSig.value = harness.armySubtab;
  if (harness.hideTicker) tickerExpandedSig.value = false;
  if (harness.hoverAttack !== null) hoverAttackProvIdSig.value = harness.hoverAttack;

  const actions: AppActions = {
    setMode: (mode: MapMode) => {
      mapModeSig.value = mode;
      stage?.setMapMode(mode);
    },
    zoomIn: () => stage?.zoomBy(1.32),
    zoomOut: () => stage?.zoomBy(1 / 1.32),
    resetView: () => stage?.fitOverviewCamera(),
    clearSelection: () => {
      selectedArmyGroupIdSig.value = null;
      stage?.setExpandedStack(null);
      if (selectedBrigadeIdsSig.value.length > 0) {
        actions.selectBrigades([], null);
      }
      stage?.selectProvince(null);
    },
    focusCountry: (tag: string, pan = false) => {
      stage?.highlightCountry(tag, pan, 1.35);
    },
    focusRegion: (regionId: number) => {
      const def = getRegionDef(regionId);
      if (!def || !stage) return;
      stage.selectProvince(def.hubProvId);
      stage.setCamera(def.cx + 120, def.cy, Math.max(stage.getCamera().zoom, 1.45));
    },
    previewCountry: (tag: string, pan = false) => {
      if (!isPlayableTag(tag)) return;
      selectedCountrySig.value = tag;
      stage?.highlightCountry(tag, pan, 1.05);
    },
    startCampaign: (tag: string) => {
      const validTag = isPlayableTag(tag) ? tag : 'GER';
      selectedCountrySig.value = validTag;
      screenModeSig.value = 'game';
      activeDrawerSig.value = null;
      selectedBrigadeIdsSig.value = [];
      selectedArmyIdSig.value = null;
      selectedArmyGroupIdSig.value = null;
      stage?.setExpandedStack(null);
      controlGroupsSig.value = {};
      orderToolModeSig.value = 'select';
      stage?.setArmyVisible(true);
      stage?.setPlayerTag(validTag);
      stage?.setOrderToolMode('select');
      stage?.selectProvince(null);
      stage?.highlightCountry(validTag, false);
      sim?.selectCountry(validTag);
      sim?.togglePause(true);
    },
    openCountrySelect: () => {
      sim?.togglePause(true);
      activeDrawerSig.value = null;
      selectedCountrySig.value = simPlayerTagSig.value;
      screenModeSig.value = 'country_select';
      stage?.setArmyVisible(false);
      stage?.highlightCountry(simPlayerTagSig.value, false);
    },
    setSpeed: (speed) => {
      sim?.setSpeed(speed);
    },
    togglePause: (paused) => {
      sim?.togglePause(paused);
    },
    toggleDrawer: (tab) => {
      activeDrawerSig.value = tab;
      syncDiplomacyStage();
    },
    queueConstruction: (regionId, building) => {
      sim?.queueConstruction(regionId, building);
    },
    cancelConstruction: (projectId) => {
      sim?.cancelConstruction(projectId);
    },
    reorderConstruction: (projectId, direction) => {
      sim?.reorderConstruction(projectId, direction);
    },
    setLineFactories: (eqType, factories) => {
      sim?.setLineFactories(eqType, factories);
    },
    setLineLockGen: (eqType, lockGen) => {
      sim?.setLineLockGen(eqType, lockGen);
    },
    switchProductionLine: (fromType, toType, count) => {
      sim?.switchProductionLine(fromType, toType, count);
    },
    toggleAutoTrade: (enabled) => {
      sim?.toggleAutoTrade(enabled);
    },
    setGovernanceLaw: (slot, lawId) => {
      sim?.setGovernanceLaw(slot, lawId);
    },
    startResearch: (techId, slotIndex) => {
      sim?.startResearch(techId, slotIndex);
    },
    cancelResearch: (slotIndex) => {
      sim?.cancelResearch(slotIndex);
    },
    setOrderToolMode: (mode) => {
      orderToolModeSig.value = mode;
      stage?.setOrderToolMode(mode);
    },
    selectBrigades: (ids, armyId) => {
      selectedBrigadeIdsSig.value = ids;
      if (armyId !== undefined) selectedArmyIdSig.value = armyId;
      if (ids.length === 0) {
        selectedArmyGroupIdSig.value = null;
        stage?.setExpandedStack(null);
      }
      routeWaypointsSig.value = [];
      routePendingTargetSig.value = null;
      const army = simArmySig.value;
      const idSet = new Set(ids);
      const stillHasEncircled = Boolean(
        army && army.brigades.some((b) => b.owner === simPlayerTagSig.value && idSet.has(b.id) && b.encircled),
      );
      if (!stillHasEncircled) breakoutTargetingSig.value = false;
      syncArmyStage();
    },
    selectDivision: (divisionId, focusCamera = false) => {
      const army = simArmySig.value;
      if (!army) return;
      const div = army.divisions.find((d) => d.id === divisionId && d.owner === simPlayerTagSig.value);
      if (!div || div.brigadeIds.length === 0) return;
      actions.selectBrigades(div.brigadeIds, div.armyId);
      if (div.provinceId !== null) stage?.selectProvince(div.provinceId);
      if (focusCamera && stage) {
        const pt = computeGroupCentroid(div.brigadeIds, army.brigades);
        if (pt) stage.setCamera(pt.x, pt.y, Math.max(stage.getCamera().zoom, 1.85));
      }
    },
    queueTraining: (template, deployProvId, armyId, divisionId) => {
      sim?.queueTraining(template, deployProvId, armyId, divisionId);
    },
    queueDivisionTraining: (templateId, deployProvId, armyId) => {
      sim?.queueDivisionTraining(templateId, deployProvId, armyId);
    },
    saveDivisionTemplate: (payload) => {
      sim?.saveDivisionTemplate(payload);
    },
    deleteDivisionTemplate: (templateId) => {
      sim?.deleteDivisionTemplate(templateId);
    },
    reorganizeDivision: (divisionId, templateId) => {
      sim?.reorganizeDivision(divisionId, templateId);
    },
    openTemplateEditorForDivision: (divisionId) => {
      const army = simArmySig.value;
      const div = army?.divisions.find((d) => d.id === divisionId && d.owner === simPlayerTagSig.value);
      editorTargetDivisionIdSig.value = divisionId;
      if (div?.templateId != null) {
        editorSelectedTemplateIdSig.value = div.templateId;
      } else if (div && army) {
        const matchBuiltin = army.divisionTemplates.find((t) => t.builtin && t.kind === div.kind);
        if (matchBuiltin) editorSelectedTemplateIdSig.value = matchBuiltin.id;
      }
      activeDrawerSig.value = 'army';
      armySubTabSig.value = 'editor';
    },
    focusProvince: (provId, pan = false) => {
      stage?.selectProvince(provId);
      if (pan && stage) {
        const prov = stage.getProvinceById(provId);
        if (prov) stage.setCamera(prov.cx + 120, prov.cy, Math.max(stage.getCamera().zoom, 1.35));
      }
    },
    cancelTraining: (orderId) => {
      sim?.cancelTraining(orderId);
    },
    createArmy: (nameZh, armyGroupId) => {
      sim?.createArmy(nameZh, armyGroupId);
    },
    disbandArmy: (armyId) => {
      sim?.disbandArmy(armyId);
    },
    assignBrigadeArmy: (brigadeId, armyId) => {
      sim?.assignBrigadeArmy(brigadeId, armyId);
    },
    reassignDivision: (divisionId, armyId) => {
      sim?.reassignDivision(divisionId, armyId);
    },
    recallOverseasDivision: (opts) => {
      sim?.recallOverseasDivision(opts);
    },
    triggerGeneralMobilization: (enabled = true) => {
      sim?.triggerGeneralMobilization(enabled);
    },
    marchBrigades: (brigadeIds, targetProvId) => {
      routeWaypointsSig.value = [];
      routePendingTargetSig.value = null;
      sim?.marchBrigades(brigadeIds, targetProvId);
      syncOrderHighlights();
    },
    marchBrigadesVia: (brigadeIds, waypointProvIds) => {
      routeWaypointsSig.value = [];
      routePendingTargetSig.value = null;
      sim?.marchBrigadesVia(brigadeIds, waypointProvIds);
      syncOrderHighlights();
    },
    orderBreakout: (brigadeIds, targetProvId) => {
      breakoutTargetingSig.value = false;
      routeWaypointsSig.value = [];
      routePendingTargetSig.value = null;
      sim?.orderBreakout(brigadeIds, targetProvId);
      syncOrderHighlights();
    },
    toggleBreakoutTargeting: (enabled) => {
      const next = typeof enabled === 'boolean' ? enabled : !breakoutTargetingSig.value;
      breakoutTargetingSig.value = next;
      routeWaypointsSig.value = [];
      routePendingTargetSig.value = null;
      syncOrderHighlights();
    },
    splitSelectedBrigades: () => {
      const army = simArmySig.value;
      const selIds = selectedBrigadeIdsSig.value;
      if (!army || selIds.length < 2) return;
      const plan = planSplitBrigades(selIds, army.brigades, army.armies, simPlayerTagSig.value);
      if (!plan) return;
      for (const op of plan.assignments) {
        sim?.assignBrigadeArmy(op.brigadeId, op.armyId);
      }
      actions.selectBrigades(plan.groupB, plan.targetArmyIdForB);
    },
    mergeSelectedBrigades: (brigadeIds, preferredArmyId = null) => {
      const army = simArmySig.value;
      const ids = brigadeIds ?? selectedBrigadeIdsSig.value;
      if (!army || ids.length < 2) return;
      const plan = planMergeBrigades(ids, preferredArmyId, army.brigades, army.armies, simPlayerTagSig.value);
      if (!plan) return;
      for (const op of plan.assignments) {
        sim?.assignBrigadeArmy(op.brigadeId, op.armyId);
      }
      actions.selectBrigades(plan.mergedBrigadeIds, plan.targetArmyId);
    },
    saveControlGroup: (slot) => {
      const selIds = selectedBrigadeIdsSig.value;
      if (selIds.length === 0) return;
      controlGroupsSig.value = saveControlGroup(controlGroupsSig.value, slot, selIds);
      syncArmyStage();
    },
    recallControlGroup: (slot, focusCamera = false) => {
      const army = simArmySig.value;
      if (!army) return false;
      const pTag = simPlayerTagSig.value;
      const liveIds = recallControlGroup(controlGroupsSig.value, slot, army.brigades, pTag);
      if (liveIds.length === 0) return false;
      const first = army.brigades.find((b) => liveIds.includes(b.id));
      actions.selectBrigades(liveIds, first?.armyId ?? null);
      if (focusCamera && stage) {
        const pt = computeGroupCentroid(liveIds, army.brigades);
        if (pt) stage.setCamera(pt.x, pt.y, Math.max(stage.getCamera().zoom, 1.55));
      }
      return true;
    },
    unlockManualOverride: (brigadeId) => {
      sim?.unlockManualOverride(brigadeId);
    },
    unlockDivisionManualOverride: (divisionId) => {
      sim?.unlockDivisionManualOverride(divisionId);
    },
    returnBrigadesToFrontline: (brigadeIds) => {
      for (const bid of brigadeIds) sim?.unlockManualOverride(bid);
    },
    bindFrontline: (armyId, targetTag) => {
      sim?.bindFrontline(armyId, targetTag);
    },
    clearFrontline: (armyId) => {
      sim?.clearFrontline(armyId);
    },
    setOffensiveArrow: (armyId, startProvId, targetProvId, bendX, bendY) => {
      sim?.setOffensiveArrow(armyId, startProvId, targetProvId, bendX, bendY);
    },
    clearOffensiveArrow: (armyId) => {
      sim?.clearOffensiveArrow(armyId);
    },
    toggleArrowActive: (armyId, active) => {
      sim?.toggleArrowActive(armyId, active);
    },
    setArmyPosture: (armyId, posture) => {
      sim?.setArmyPosture(armyId, posture);
    },
    assignCommander: (armyId, commanderId) => {
      sim?.assignCommander(armyId, commanderId);
    },
    toggleArmyMotorizedSupply: (armyId, enabled) => {
      sim?.toggleArmyMotorizedSupply(armyId, enabled);
    },
    toggleColorblindMode: (enabled) => {
      const next = typeof enabled === 'boolean' ? enabled : !colorblindModeSig.value;
      colorblindModeSig.value = next;
      stage?.setColorblind(next);
    },
    openBattleReport: (provId) => {
      selectedBattleProvIdSig.value = provId;
      activeDrawerSig.value = 'battle';
      syncArmyStage();
    syncDiplomacyStage();
    },
    openDirectiveModal: (open) => {
      const next = typeof open === 'boolean' ? open : !directiveModalOpenSig.value;
      directiveModalOpenSig.value = next;
      if (next) activeDrawerSig.value = null;
    },
    startDirective: (directiveId) => {
      sim?.startDirective(directiveId);
    },
    cancelDirective: () => {
      sim?.cancelDirective();
    },
    setStandingDirective: (standingId) => {
      sim?.setStandingDirective(standingId);
    },
    setHistoricalAi: (enabled) => {
      sim?.setHistoricalAi(enabled);
    },
    resolveEventOption: (eventId, optionId) => {
      sim?.resolveEventOption(eventId, optionId);
    },
    selectDiploTarget: (tag) => {
      selectedDiploTargetSig.value = tag;
      syncDiplomacyStage();
    },
    diploAction: (targetTag, kind, lendLeaseEq) => {
      sim?.diploAction(targetTag, kind, lendLeaseEq);
    },
    openDeclareWarPreview: (targetTag) => {
      sim?.setWarPreviewTarget(targetTag);
    },
    confirmDeclareWar: (targetTag) => {
      sim?.declareWarConfirm(targetTag);
    },
    respondGuaranteeCall: (callId, honor) => {
      sim?.respondGuaranteeCall(callId, honor);
    },
    peaceSubmitDemand: (action, opts) => {
      sim?.peaceSubmitDemand(action, opts);
    },
    peaceUndoDemand: (demandId) => {
      sim?.peaceUndoDemand(demandId);
    },
    peaceNextRound: () => {
      sim?.peaceNextRound();
    },
    peaceFinalize: () => {
      sim?.peaceFinalize();
    },
    dismissVictoryLedger: () => {
      sim?.dismissVictoryLedger();
    },
  };

  const uiRoot = document.getElementById('ui-root');
  if (uiRoot) {
    render(<AppShell actions={actions} />, uiRoot);
  }

  const syncOrderHighlights = () => {
    if (!stage) return;
    const army = simArmySig.value;
    const selIds = selectedBrigadeIdsSig.value;
    if (screenModeSig.value !== 'game' || !army || selIds.length === 0) {
      stage.setOrderNeighborHighlights(null, null);
      stage.setRoutePreview(null);
      return;
    }
    const selSet = new Set(selIds);
    const pTag = simPlayerTagSig.value;
    const selectedBrigs = army.brigades.filter((b) => b.owner === pTag && selSet.has(b.id));
    if (selectedBrigs.length === 0) {
      stage.setOrderNeighborHighlights(null, null);
      stage.setRoutePreview(null);
      return;
    }
    const ctx = buildOrderAccessContext(pTag, simCombatSig.value, simDiplomacySig.value);
    const encircledBrigs = selectedBrigs.filter((b) => b.encircled);
    if (breakoutTargetingSig.value && encircledBrigs.length > 0) {
      const hl = computeNeighborOrderHighlights(encircledBrigs, pTag, ctx);
      stage.setOrderNeighborHighlights(null, hl.attackProvIds);
    } else {
      const hl = computeNeighborOrderHighlights(selectedBrigs, pTag, ctx);
      stage.setOrderNeighborHighlights(hl.moveProvIds, hl.attackProvIds);
    }

    const wps = routeWaypointsSig.value;
    const pending = routePendingTargetSig.value;
    const hov = hoveredProvSig.value;
    const hovId = hoverAttackProvIdSig.value ?? (hov && !hov.isSea ? hov.id : null);

    let targets: number[] = [];
    let awaitingConfirm = false;
    if (pending !== null) {
      targets = [...wps, pending];
      awaitingConfirm = true;
    } else if (hovId !== null) {
      const hKind = classifyOrderTarget(hovId, selectedBrigs, pTag, ctx);
      if (hKind !== 'invalid' && hKind !== 'same_province') {
        targets = [...wps, hovId];
      } else if (wps.length > 0) {
        targets = [...wps];
        awaitingConfirm = true;
      }
    } else if (wps.length > 0) {
      targets = [...wps];
      awaitingConfirm = true;
    }

    const preview =
      targets.length > 0
        ? buildRoutePreview(
            selectedBrigs,
            army.armies,
            pTag,
            army.playerArmySpeedModPermille,
            targets,
            ctx,
            awaitingConfirm,
          )
        : null;
    const hideTargetPill = Boolean(
      preview && preview.isAttack && !preview.awaitingConfirm && wps.length === 0,
    );
    stage.setRoutePreview(preview, hideTargetPill);
  };

  const syncDiplomacyStage = () => {
    if (!stage) return;
    const glowTarget = activeDrawerSig.value === 'diplomacy' ? selectedDiploTargetSig.value : null;
    stage.updateDiplomacyOverlay(simDiplomacySig.value, simWarPreviewSig.value, glowTarget);
    syncOrderHighlights();
  };

  const syncArmyStage = () => {
    const army = simArmySig.value;
    if (!army || !stage) return;
    stage.setPlayerTag(simPlayerTagSig.value);
    stage.updateArmyOverlay(
      army.armies,
      army.brigades,
      selectedBrigadeIdsSig.value,
      selectedArmyIdSig.value,
      simCombatSig.value,
      selectedBattleProvIdSig.value,
      controlGroupsSig.value,
      army.divisions,
      army.armyGroups,
      selectedArmyGroupIdSig.value,
    );
    if (perfBadgeEnabledSig.value) {
      renderPerfSig.value = stage.getCounterPerfMetrics();
    }
    syncOrderHighlights();
  };

  try {
    sim = new SimClient({
      onSnapshot: (snap, dispatches, industry, governance, tech, army, combat, logistics, directives, events, territory, diploBundle, perf) => {
        if (perf) simPerfSig.value = perf;
        applyWorldSnapshot(snap, dispatches, industry, governance, tech, army, combat, logistics, directives, events, territory, diploBundle);
        if (territory && stage) {
          stage.applyOwnershipOverrides(territory.revision, territory.overrides);
        }
        if (industry && stage) {
          stage.updateIndustryRegions(industry.regions);
        }
        if (army && stage) {
          syncArmyStage();
        }
        if (stage && (snap.supplyByProv || logistics)) {
          stage.updateSupplyOverlay(
            snap.supplyByProv ?? simSupplyByProvSig.value,
            logistics?.allHubs ?? null,
            snap.tick,
          );
        }
        if (stage && diploBundle) {
          syncDiplomacyStage();
        }
      },
    });

    const initialPaused =
      harness.paused !== null ? harness.paused : harness.autotest || harness.screen === 'country_select';
    const initialSpeed = harness.speed ?? 2;

    const [, bundle] = await Promise.all([
      loadMeridianFonts(),
      loadEurope1936Map(),
      sim.initScenario({
        scenarioId: harness.scenario,
        countryTag: initialTag,
        seed: harness.seed,
        startDate: harness.date ?? undefined,
        fastForwardTicks: harness.tick ?? undefined,
        paused: initialPaused,
        speed: initialSpeed,
        autoTrade: harness.autotrade ?? undefined,
        initialQueue: harness.queue.length > 0 ? harness.queue : undefined,
        crisisPermille: harness.crisisPermille ?? undefined,
        playerAp: harness.ap ?? undefined,
        playerMobilizationPermille: harness.mobilizationPermille ?? undefined,
        playerAtWar: harness.atWar || undefined,
        playerAtWarWithMajor: harness.atWarMajor || undefined,
        playerHomelandInvaded: harness.homelandInvaded || undefined,
        playerArmyInferior: harness.armyInferior || undefined,
        initialLaws: harness.laws.length > 0 ? harness.laws : undefined,
        initialResearch: harness.research.length > 0 ? harness.research : undefined,
        demoFrontline: harness.demoFrontline ?? undefined,
        mockWar: harness.mockWar ?? undefined,
        initialTraining: harness.train.length > 0 ? harness.train.map((template) => ({ template })) : undefined,
        triggerEvent: harness.triggerEvent ?? undefined,
        demoEvent: harness.demoEvent ?? undefined,
        previewDeclareWar: harness.previewDeclareWar ?? undefined,
        mockPeaceConference: harness.mockPeaceConference ?? undefined,
        mockVictoryLedger: harness.mockVictoryLedger || undefined,
        suppressFastForwardModals:
          (harness.autotest && (Boolean(harness.date) || Boolean(harness.tick)) && !harness.triggerEvent) || undefined,
        demoBattleReport: harness.demoBattleReport || undefined,
        demoPincer: harness.demoPincer || undefined,
        demoSplitGroups: harness.demoSplitGroups || undefined,
        encircleDays: harness.encircleDays ?? undefined,
        demoEncircleWarning: harness.demoEncircleWarning || undefined,
        demoBreakout: harness.demoBreakout || undefined,
        demoEncircleWipeout: harness.demoEncircleWipeout || undefined,
        armyPosture: harness.armyPosture ?? undefined,
        demoRecall: harness.demoRecall ?? undefined,
        stressPreset: harness.stress ?? undefined,
        demoToe: harness.demoToe ?? undefined,
        demoS4: harness.demoS4 ?? undefined,
      }),
    ]);

    mapCountsSig.value = { land: bundle.meta.landCount, sea: bundle.meta.seaCount };

    const mapRoot = document.getElementById('map-root');
    if (!mapRoot) throw new Error('#map-root element missing');

    const resolveActiveArmyId = (): number | null => {
      const cur = selectedArmyIdSig.value;
      const armySnap = simArmySig.value;
      if (!armySnap) return null;
      const ownArmies = armySnap.armies.filter((a) => a.owner === simPlayerTagSig.value);
      if (cur !== null && ownArmies.some((a) => a.id === cur)) return cur;
      return ownArmies[0]?.id ?? null;
    };

    const handleDirectOrderClick = (provId: number | null, shiftKey = false): boolean => {
      if (screenModeSig.value !== 'game') return false;
      const selIds = selectedBrigadeIdsSig.value;
      const army = simArmySig.value;
      if (selIds.length === 0 || !army) return false;
      const pTag = simPlayerTagSig.value;
      const selSet = new Set(selIds);
      const selectedBrigs = army.brigades.filter((b) => b.owner === pTag && selSet.has(b.id));
      if (selectedBrigs.length === 0) return false;

      const ctx = buildOrderAccessContext(pTag, simCombatSig.value, simDiplomacySig.value);
      if (breakoutTargetingSig.value && provId !== null) {
        const encircledBrigs = selectedBrigs.filter((b) => b.encircled);
        const hl = computeNeighborOrderHighlights(encircledBrigs, pTag, ctx);
        if (encircledBrigs.length > 0 && hl.attackProvIds.has(provId)) {
          actions.orderBreakout(encircledBrigs.map((b) => b.id), provId);
          return true;
        }
        breakoutTargetingSig.value = false;
        syncOrderHighlights();
        return true;
      }
      const kind = classifyOrderTarget(provId, selectedBrigs, pTag, ctx);
      if (
        provId !== null &&
        (kind === 'adjacent_move' || kind === 'adjacent_attack' || kind === 'remote_move' || kind === 'remote_attack')
      ) {
        const curWps = routeWaypointsSig.value;
        if (shiftKey) {
          // Shift+LeftClick appends a waypoint and keeps route in preview mode
          const nextWps = curWps[curWps.length - 1] === provId ? curWps : [...curWps, provId];
          const testPrev = buildRoutePreview(
            selectedBrigs,
            army.armies,
            pTag,
            army.playerArmySpeedModPermille,
            nextWps,
            ctx,
            true,
          );
          if (testPrev) {
            routeWaypointsSig.value = nextWps;
            routePendingTargetSig.value = null;
            syncOrderHighlights();
          }
          return true;
        }

        // Confirm multi-leg waypoint chain when releasing Shift and clicking final target or re-clicking last waypoint
        if (curWps.length > 0) {
          const finalChain = curWps[curWps.length - 1] === provId ? curWps : [...curWps, provId];
          actions.marchBrigadesVia(selIds, finalChain);
          return true;
        }

        // Direct adjacent click -> immediate order; remote click -> first click previews, second click confirms
        if (kind === 'adjacent_move' || kind === 'adjacent_attack') {
          actions.marchBrigades(selIds, provId);
          return true;
        }
        if (routePendingTargetSig.value === provId) {
          actions.marchBrigades(selIds, provId);
          return true;
        }
        const remotePrev = buildRoutePreview(
          selectedBrigs,
          army.armies,
          pTag,
          army.playerArmySpeedModPermille,
          [provId],
          ctx,
          true,
        );
        if (remotePrev) {
          routePendingTargetSig.value = provId;
          syncOrderHighlights();
        }
        return true;
      }
      if (kind === 'same_province') return true;
      actions.selectBrigades([], null);
      stage?.selectProvince(null);
      return true;
    };

    stage = await MapStage.create(mapRoot, bundle, {
      onHoverProvince: (p) => {
        hoveredProvSig.value = p;
        syncOrderHighlights();
      },
      onSelectProvince: (p) => {
        if (screenModeSig.value === 'country_select') {
          if (p && !p.isSea && isPlayableTag(p.owner)) {
            actions.previewCountry(p.owner, false);
          }
          return;
        }
        selectedProvSig.value = p;
        // Batch 09: clicking foreign land territory opens F2 DiplomacyDrawer & draws 4px vermilion glow
        if (
          p &&
          !p.isSea &&
          p.owner !== simPlayerTagSig.value &&
          isPlayableTag(p.owner) &&
          orderToolModeSig.value === 'select' &&
          mapReadySig.value
        ) {
          selectedDiploTargetSig.value = p.owner;
          directiveModalOpenSig.value = false;
          activeDrawerSig.value = 'diplomacy';
          syncDiplomacyStage();
        }
      },
      onCameraChange: (cam) => {
        cameraSig.value = cam;
        if (stage && perfBadgeEnabledSig.value) {
          renderPerfSig.value = stage.getCounterPerfMetrics();
        }
      },
      onOverlayBoxesChange: (boxes) => {
        mapOverlayBoxesSig.value = boxes;
      },
      onClickCounter: (hit, modifiers) => {
        if (screenModeSig.value !== 'game') return;
        if (hit.owner === simPlayerTagSig.value) {
          if (hit.lodTier === 0) {
            selectedArmyGroupIdSig.value = hit.armyGroupId ?? null;
            actions.selectBrigades(hit.brigadeIds, hit.armyId);
            stage?.selectProvince(hit.provinceId);
            return;
          }
          selectedArmyGroupIdSig.value = null;
          if (hit.isDivisionStack && hit.stackKey) {
            stage?.setExpandedStack(hit.stackKey);
            const army = simArmySig.value;
            if (army) {
              const sel = resolveDivisionClickSelection(
                hit.brigadeIds,
                army.brigades,
                simPlayerTagSig.value,
                false,
              );
              actions.selectBrigades(sel.brigadeIds, sel.armyId);
            } else {
              actions.selectBrigades(hit.brigadeIds, hit.armyId);
            }
            stage?.selectProvince(hit.provinceId);
            return;
          }
          const army = simArmySig.value;
          if (army) {
            const sel = resolveDivisionClickSelection(
              hit.brigadeIds,
              army.brigades,
              simPlayerTagSig.value,
              Boolean(modifiers?.altKey),
            );
            actions.selectBrigades(sel.brigadeIds, sel.armyId);
          } else {
            actions.selectBrigades(hit.brigadeIds, hit.armyId);
          }
          stage?.selectProvince(hit.provinceId);
          return;
        }
        if (selectedBrigadeIdsSig.value.length > 0 && handleDirectOrderClick(hit.provinceId)) {
          return;
        }
        stage?.selectProvince(hit.provinceId);
      },
      onDoubleClickCounter: (hit) => {
        if (screenModeSig.value !== 'game' || hit.owner !== simPlayerTagSig.value) return;
        const army = simArmySig.value;
        if (!army) return;
        const sameTypeIds = selectSameTypeInProvince(
          army.brigades,
          simPlayerTagSig.value,
          hit.provinceId,
          hit.leadType,
        );
        if (sameTypeIds.length > 0) {
          actions.selectBrigades(sameTypeIds, hit.armyId);
          stage?.selectProvince(hit.provinceId);
        }
      },
      onMergeCounters: (src, tgt) => {
        if (screenModeSig.value !== 'game') return;
        const combined = Array.from(new Set([...src.brigadeIds, ...tgt.brigadeIds]));
        actions.mergeSelectedBrigades(combined, tgt.armyId ?? src.armyId);
      },
      onLeftClickProvince: (prov, shiftKey) => {
        if (screenModeSig.value !== 'game' || selectedBrigadeIdsSig.value.length === 0) return false;
        return handleDirectOrderClick(prov && !prov.isSea ? prov.id : null, shiftKey);
      },
      onClickBattle: (battle) => {
        if (screenModeSig.value !== 'game') return;
        actions.openBattleReport(battle.provinceId);
      },
      onMarqueeSelect: (ids) => {
        if (screenModeSig.value !== 'game') return;
        const first = simArmySig.value?.brigades.find((b) => ids.includes(b.id));
        actions.selectBrigades(ids, first?.armyId ?? null);
      },
      onRightClickProvince: (prov) => {
        if (screenModeSig.value !== 'game') return;
        const pTag = simPlayerTagSig.value;
        const selIds = selectedBrigadeIdsSig.value;
        const ctx = buildOrderAccessContext(pTag, simCombatSig.value, simDiplomacySig.value);
        const ctrl = ctx.getController(prov.id);
        const canOrder = ctrl === pTag || ctx.accessTags.has(ctrl) || ctx.hostileTags.has(ctrl);
        if (canOrder && selIds.length > 0) {
          const curWps = routeWaypointsSig.value;
          if (curWps.length > 0) {
            const chain = curWps[curWps.length - 1] === prov.id ? curWps : [...curWps, prov.id];
            actions.marchBrigadesVia(selIds, chain);
          } else {
            actions.marchBrigades(selIds, prov.id);
          }
        } else if (ctrl !== pTag) {
          const aid = resolveActiveArmyId();
          if (aid !== null) actions.bindFrontline(aid, ctrl);
        }
      },
      onOrderClickProvince: (prov) => {
        if (screenModeSig.value !== 'game') return;
        const mode = orderToolModeSig.value;
        const pTag = simPlayerTagSig.value;
        if (mode === 'march') {
          const selIds = selectedBrigadeIdsSig.value;
          if (selIds.length > 0 && prov.owner === pTag) actions.marchBrigades(selIds, prov.id);
        } else if (mode === 'frontline' && prov.owner !== pTag) {
          const aid = resolveActiveArmyId();
          if (aid !== null) {
            actions.bindFrontline(aid, prov.owner);
            actions.setOrderToolMode('select');
          }
        } else if (mode === 'arrow' && prov.owner !== pTag) {
          const aid = resolveActiveArmyId();
          if (aid !== null) {
            actions.setOffensiveArrow(aid, null, prov.id);
            actions.setOrderToolMode('select');
          }
        }
      },
      onArrowDragComplete: (startProv, endProv) => {
        if (screenModeSig.value !== 'game') return;
        const aid = resolveActiveArmyId();
        if (aid !== null && endProv.owner !== simPlayerTagSig.value) {
          const startId = startProv.owner === simPlayerTagSig.value ? startProv.id : null;
          actions.setOffensiveArrow(aid, startId, endProv.id);
          actions.setOrderToolMode('select');
        }
      },
    });

    stage.setAutotest(harness.autotest);
    stage.setColorblind(harness.colorblind);
    stage.setPlayerTag(initialTag);
    stage.setArmyVisible(harness.screen === 'game');
    if (simIndustrySig.value) {
      stage.updateIndustryRegions(simIndustrySig.value.regions);
    }
    if (simTerritorySig.value) {
      stage.applyOwnershipOverrides(simTerritorySig.value.revision, simTerritorySig.value.overrides);
    }
    stage.updateSupplyOverlay(
      simSupplyByProvSig.value,
      simLogisticsSig.value?.allHubs ?? null,
      simTickSig.value,
    );
    if (harness.motorized && simArmySig.value) {
      const firstArmy = simArmySig.value.armies.find((a) => a.owner === initialTag);
      if (firstArmy) sim?.toggleArmyMotorizedSupply(firstArmy.id, true);
    }
    if (harness.selectArmy !== null && simArmySig.value) {
      const own = simArmySig.value.armies.filter((a) => a.owner === initialTag);
      const picked = own[harness.selectArmy - 1] ?? own[0];
      if (picked) {
        selectedArmyIdSig.value = picked.id;
        selectedBrigadeIdsSig.value = picked.brigadeIds;
      }
    }
    if (harness.selectDivision !== null && simArmySig.value) {
      const ownDivs = simArmySig.value.divisions.filter((d) => d.owner === initialTag);
      const picked = ownDivs[harness.selectDivision - 1] ?? ownDivs[0];
      if (picked) {
        selectedBrigadeIdsSig.value = picked.brigadeIds;
        selectedArmyIdSig.value = picked.armyId;
      }
    }
    if (harness.selectBrigades.length > 0 && simArmySig.value) {
      const validIds = harness.selectBrigades.filter((id) =>
        simArmySig.value!.brigades.some((b) => b.id === id && b.owner === initialTag),
      );
      if (validIds.length > 0) {
        const first = simArmySig.value.brigades.find((b) => b.id === validIds[0]);
        selectedBrigadeIdsSig.value = validIds;
        selectedArmyIdSig.value = first?.armyId ?? null;
      }
    } else if (harness.selectStackProv !== null && simArmySig.value) {
      const inProv = simArmySig.value.brigades.filter(
        (b) => b.owner === initialTag && b.provinceId === harness.selectStackProv,
      );
      if (inProv.length > 0) {
        selectedBrigadeIdsSig.value = inProv.map((b) => b.id);
        selectedArmyIdSig.value = inProv[0]!.armyId;
      }
    }
    if (harness.demoSplitGroups && simArmySig.value) {
      const at245 = simArmySig.value.brigades
        .filter((b) => b.owner === initialTag && b.provinceId === 245)
        .sort((a, b) => a.id - b.id);
      const grp1 = at245.filter((b) => b.armyId !== null).map((b) => b.id);
      const grp2 = at245.filter((b) => b.armyId === null).map((b) => b.id);
      let cgs: Record<number, number[]> = {};
      if (grp1.length > 0) cgs = saveControlGroup(cgs, 1, grp1);
      if (grp2.length > 0) cgs = saveControlGroup(cgs, 2, grp2);
      controlGroupsSig.value = cgs;
      if (grp2.length > 0) {
        selectedBrigadeIdsSig.value = grp2;
        selectedArmyIdSig.value = null;
      }
    }
    if (harness.demoBreakout && simArmySig.value) {
      const trapped = simArmySig.value.brigades
        .filter((b) => b.owner === initialTag && b.encircled && b.provinceId === 389)
        .sort((a, b) => a.id - b.id);
      const picked =
        trapped.length > 0
          ? trapped
          : simArmySig.value.brigades.filter((b) => b.owner === initialTag && b.encircled);
      if (picked.length > 0) {
        selectedBrigadeIdsSig.value = picked.map((b) => b.id);
        selectedArmyIdSig.value = picked[0]!.armyId;
        breakoutTargetingSig.value = true;
        if (harness.hoverAttack === null) hoverAttackProvIdSig.value = 403;
      }
    }
    if (harness.waypoints.length > 0) {
      routeWaypointsSig.value = harness.waypoints;
    }
    if (harness.previewMoveTo !== null) {
      routePendingTargetSig.value = harness.previewMoveTo;
    }
    if (harness.demoS4 === 'upgrade_1941' && simArmySig.value) {
      const armBrig = simArmySig.value.brigades.find(
        (b) => b.owner === initialTag && b.template === 'ARM' && b.armyId !== null,
      );
      if (armBrig) {
        selectedArmyIdSig.value = armBrig.armyId;
        selectedBrigadeIdsSig.value = [armBrig.id];
      }
    }
    if (harness.demoS4 === 'editor_gen' && simArmySig.value) {
      const pzTmpl = (simArmySig.value.divisionTemplates ?? []).find((t) => t.kind === 'PZ_DIV');
      if (pzTmpl) editorSelectedTemplateIdSig.value = pzTmpl.id;
    }
    if (harness.demoS4 === 'supply_weights' && simArmySig.value && harness.selectProv === null) {
      const armLow = simArmySig.value.brigades.find(
        (b) => b.owner === initialTag && b.template === 'ARM' && b.supplyStatus !== 'ok',
      );
      if (armLow) {
        stage.selectProvince(armLow.provinceId);
        const pRec = bundle.meta.provinces.find((p) => p.id === armLow.provinceId);
        if (pRec) stage.setCamera(pRec.cx + 120, pRec.cy + 40, 1.55);
      }
    }
    if (harness.panel === 'battle' && simCombatSig.value && simCombatSig.value.battles.length > 0) {
      const requested = harness.selectBattle !== null
        ? simCombatSig.value.battles.find((b) => b.provinceId === harness.selectBattle)
        : undefined;
      selectedBattleProvIdSig.value = (requested ?? simCombatSig.value.battles[0]!).provinceId;
    }
    syncArmyStage();
    syncDiplomacyStage();

    actions.setMode(harness.mapmode);
    if (harness.cam) {
      stage.setCamera(harness.cam.x, harness.cam.y, harness.cam.zoom);
    } else if (harness.screen === 'country_select') {
      // Frame continental Europe cleanly beside the right dossier folder
      stage.setCamera(1880, 1615, 0.50);
      stage.highlightCountry(initialTag, false);
    } else if (harness.previewDeclareWar) {
      // Frame Britain, France, Germany & Poland cleanly above the bottom-centered war preview modal
      stage.setCamera(1760, 1790, 0.68);
    } else if (harness.mockPeaceConference) {
      // Frame Central Europe on the left side beside the two-round peace conference ledger
      stage.setCamera(2080, 1520, 0.78);
    } else if (harness.mapmode === 'industry' && initialTag === 'GER') {
      // Frame Ruhr, Rhine, Berlin & Silesia cleanly to the left of the 380px F3 drawer
      stage.setCamera(1740, 1595, 1.32);
    }

    if (harness.expandStackProv !== null && simArmySig.value) {
      const pid = harness.expandStackProv;
      const ownDivsAtProv = simArmySig.value.divisions.filter(
        (d) => d.owner === initialTag && d.provinceId === pid,
      );
      if (ownDivsAtProv.length >= 2) {
        stage.setExpandedStack(`${pid}:${initialTag}`);
      } else {
        const ownerCounts = new Map<string, number>();
        for (const d of simArmySig.value.divisions) {
          if (d.provinceId === pid) ownerCounts.set(d.owner, (ownerCounts.get(d.owner) ?? 0) + 1);
        }
        const multiOwner = Array.from(ownerCounts.entries()).find(([, cnt]) => cnt >= 2)?.[0];
        if (multiOwner) stage.setExpandedStack(`${pid}:${multiOwner}`);
      }
    }
    if (harness.demoToe === 'custom' && simArmySig.value) {
      const customTmpl = simArmySig.value.divisionTemplates.find((t) => !t.builtin);
      if (customTmpl) editorSelectedTemplateIdSig.value = customTmpl.id;
    }
    if (harness.selectProv !== null) {
      stage.selectProvince(harness.selectProv);
    }
    if (harness.hoverProv !== null) {
      stage.hoverProvince(harness.hoverProv);
    }
    if (harness.about) {
      showCreditsSig.value = true;
    }

    const liveStage = stage;
    window.__MERIDIAN_DEBUG__ = {
      setCamera: (x, y, zoom) => liveStage.setCamera(x, y, zoom),
      getCamera: () => liveStage.getCamera(),
      selectProvince: (id) => liveStage.selectProvince(id),
      hoverProvince: (id) => liveStage.hoverProvince(id),
      setMapMode: (m) => actions.setMode(m),
      setExpandedStack: (key) => liveStage.setExpandedStack(key),
      getPerf: () => ({
        ...liveStage.getCounterPerfMetrics(),
        ...simPerfSig.value,
      }),
      getStats: () => ({
        landCount: bundle.meta.landCount,
        seaCount: bundle.meta.seaCount,
        zoom: liveStage.getCamera().zoom,
        lodTier: liveStage.getCurrentLodTier(),
        tick: simTickSig.value,
        playerTag: simPlayerTagSig.value,
        screen: screenModeSig.value,
      }),
    };

    stage.renderNow();
    mapReadySig.value = true;
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    window.__MERIDIAN_READY__ = true;
  } catch (err) {
    console.error('[meridian] bootstrap failed:', err);
    loadErrorSig.value = err instanceof Error ? err.message : String(err);
  }
}

void bootstrap();
