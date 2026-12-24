import { COMPOST_KG_PER_PLANT } from '../../systems/areaActions.js';
import { getIcon } from '../../icons/index.js';
import { fmtHours, makeSquareBtn } from './shared.js';

export const areaModalMethods = {
  openAreaActionsModal(analysis, callbacks) {
    const {
      rect, resourceGroups, sproutsInInv, fertilizablePlants,
      compostKgInInv, maxFertilizeCount, harvestablePlants, cuttablePlants,
    } = analysis;
    const totalResCount = resourceGroups.reduce((a, g) => a + g.count, 0);
    const anyPlantable = sproutsInInv.some(s => s.plantableCount > 0);

    this.openActionModal(`Выделенная зона (${rect.widthM} × ${rect.heightM} м)`, (body) => {
      const renderMain = () => {
        body.innerHTML = '';
        const grid = document.createElement('div');
        grid.className = 'sq-action-grid';
        const groundKeys = ['stick', 'stone', 'cactus', 'loot_ground'];
        const groundCount = resourceGroups.filter(g => groundKeys.includes(g.key)).reduce((a, g) => a + g.count, 0);

        grid.appendChild(makeSquareBtn({
          iconKey: 'crate',
          label: `С земли (${groundCount})`,
          active: groundCount > 0,
          disabled: groundCount === 0,
          title: 'В ускоренном режиме собрать по очереди все палки, камни, кактусы и выпавшие предметы',
          onClick: () => {
            const keys = resourceGroups.filter(g => groundKeys.includes(g.key)).map(g => g.key);
            this.closeActionModal();
            callbacks.onGather?.(keys);
          },
        }));
        grid.appendChild(makeSquareBtn({
          iconKey: 'stone_pickaxe',
          label: `Ресурсы (${totalResCount})`,
          disabled: resourceGroups.length === 0,
          title: 'Выбрать типы найденных ресурсов в зоне и поочерёдно собрать их',
          onClick: () => renderGatherPicker(),
        }));
        grid.appendChild(makeSquareBtn({
          iconKey: 'bush_sprout',
          label: `Посадить (${sproutsInInv.length})`,
          disabled: sproutsInInv.length === 0 || !anyPlantable,
          title: 'Посадить ростки из инвентаря максимально плотной сеткой в выделенной области',
          onClick: () => renderPlantPicker(),
        }));
        grid.appendChild(makeSquareBtn({
          iconKey: 'clay',
          label: `Компост (${maxFertilizeCount})`,
          disabled: maxFertilizeCount === 0,
          title: `Удобрить ростки/посевы компостом (${COMPOST_KG_PER_PLANT} кг на растение, ускорение ×1.6)`,
          onClick: () => { this.closeActionModal(); callbacks.onFertilize?.(); },
        }));
        grid.appendChild(makeSquareBtn({
          iconKey: 'blue_berry',
          label: `Урожай (${harvestablePlants.length})`,
          disabled: harvestablePlants.length === 0,
          title: 'Собрать все созревшие кусты и с/х культуры в выделенной зоне',
          onClick: () => { this.closeActionModal(); callbacks.onHarvest?.(); },
        }));
        grid.appendChild(makeSquareBtn({
          iconKey: 'knife',
          label: `Срезать (${cuttablePlants.length})`,
          danger: true,
          disabled: cuttablePlants.length === 0,
          title: 'Срубить/срезать все кусты и растения в выделенной зоне',
          onClick: () => { this.closeActionModal(); callbacks.onCut?.(); },
        }));
        body.appendChild(grid);

        const info = document.createElement('div');
        info.className = 'craft-modal-reqs';
        info.innerHTML = `
          <div class="req-line"><span>Ресурсов в зоне:</span><span><b>${totalResCount}</b> (${resourceGroups.length} типов)</span></div>
          <div class="req-line"><span>Ростков в инвентаре:</span><span><b>${sproutsInInv.reduce((a, s) => a + s.count, 0)} шт</b> (${sproutsInInv.length} видов)</span></div>
          <div class="req-line"><span>Неудобренных посадок:</span><span><b>${fertilizablePlants.length}</b> (Компост: ${compostKgInInv} кг → на ${maxFertilizeCount})</span></div>
          <div class="req-line"><span>Урожай / Растения:</span><span><b>${harvestablePlants.length}</b> / <b>${cuttablePlants.length}</b></span></div>`;
        body.appendChild(info);

        const acts = document.createElement('div');
        acts.className = 'item-modal-actions';
        const bClose = document.createElement('button');
        bClose.className = 'btn-cancel'; bClose.textContent = 'Отмена';
        bClose.onclick = () => this.closeActionModal();
        acts.appendChild(bClose);
        body.appendChild(acts);
      };

      const renderGatherPicker = () => {
        body.innerHTML = '';
        const selected = new Set(resourceGroups.filter(g => g.canGather).map(g => g.key));
        const head = document.createElement('div');
        head.className = 'subtext';
        head.style.textAlign = 'center';
        head.textContent = 'Отметьте типы ресурсов, которые нужно собрать в выделенной зоне:';
        body.appendChild(head);

        const list = document.createElement('div');
        list.style.cssText = 'display:flex;flex-direction:column;gap:5px;max-height:240px;overflow-y:auto;';
        const syncStartBtn = () => {
          const btn = body.querySelector('#area-gth-go');
          if (btn) btn.disabled = selected.size === 0;
        };

        for (const g of resourceGroups) {
          const row = document.createElement('label');
          row.className = 'socket-row';
          row.style.cursor = g.canGather ? 'pointer' : 'not-allowed';
          if (!g.canGather) row.style.opacity = '0.55';
          const estTxt = g.estMinutes >= 60 ? fmtHours(g.estMinutes / 60) : `${Math.max(1, Math.round(g.estMinutes))} мин`;
          row.innerHTML = `
            <span style="display:flex;align-items:center;gap:6px">
              <input type="checkbox" ${selected.has(g.key) ? 'checked' : ''} ${g.canGather ? '' : 'disabled'} />
              <span style="width:18px;height:18px;display:inline-flex">${getIcon(g.iconKey)}</span>
              <b>${g.name}</b>
            </span>
            <span class="subtext">${g.count} шт • ~${g.totalKg} кг • ${g.canGather ? estTxt : `<span class="req-miss">${g.missingTool}</span>`}</span>`;
          const cb = row.querySelector('input');
          cb.onchange = () => {
            if (cb.checked) selected.add(g.key); else selected.delete(g.key);
            syncStartBtn();
          };
          list.appendChild(row);
        }
        body.appendChild(list);

        const acts = document.createElement('div');
        acts.className = 'item-modal-actions';
        const bGo = document.createElement('button');
        bGo.id = 'area-gth-go'; bGo.className = 'btn-confirm'; bGo.textContent = 'Собрать выбранное';
        bGo.disabled = selected.size === 0;
        bGo.onclick = () => { const keys = [...selected]; this.closeActionModal(); callbacks.onGather?.(keys); };
        const bBack = document.createElement('button');
        bBack.className = 'sort-btn'; bBack.textContent = '← Назад';
        bBack.onclick = renderMain;
        acts.appendChild(bGo); acts.appendChild(bBack);
        body.appendChild(acts);
      };

      const renderPlantPicker = () => {
        body.innerHTML = '';
        const head = document.createElement('div');
        head.className = 'subtext';
        head.style.textAlign = 'center';
        head.textContent = 'Выберите росток из инвентаря для плотной посадки по сетке:';
        body.appendChild(head);

        const tGrid = document.createElement('div');
        tGrid.className = 'tile-grid';
        for (const sp of sproutsInInv) {
          const ok = sp.plantableCount > 0;
          const tile = document.createElement('div');
          tile.className = `craft-tile ${ok ? 'available' : 'unavailable'}`;
          tile.title = ok
            ? `${sp.itemName}: есть ${sp.count} шт, свободных мест в зоне: ${sp.freeSpots} (будет посажено ${sp.plantableCount})`
            : `${sp.itemName}: нет подходящих мест (${sp.rejectedTempCount > 0 ? 'неподходящая температура' : 'занято/вода'})`;
          tile.innerHTML = `
            <div class="craft-tile-title">${sp.name}</div>
            <div class="craft-tile-ico">${getIcon(sp.iconKey)}</div>
            <div class="subtext" style="font-size:9.5px">${sp.plantableCount} / ${sp.count} шт</div>`;
          if (ok) {
            tile.onclick = () => { this.closeActionModal(); callbacks.onPlant?.(sp); };
          }
          tGrid.appendChild(tile);
        }
        body.appendChild(tGrid);

        const acts = document.createElement('div');
        acts.className = 'item-modal-actions';
        const bBack = document.createElement('button');
        bBack.className = 'sort-btn'; bBack.textContent = '← Назад';
        bBack.onclick = renderMain;
        acts.appendChild(bBack);
        body.appendChild(acts);
      };

      renderMain();
    }, () => callbacks.onClose?.());
  },
};
