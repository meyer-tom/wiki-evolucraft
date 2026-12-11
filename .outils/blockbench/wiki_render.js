/**
 * Plugin Blockbench : Rendu Wiki Evolucraft
 *
 * Exporte le rendu "GUI" (angle d'inventaire en jeu) de chaque modèle ouvert,
 * recadré au plus près et ajusté en 98x98 sur fond transparent, comme les
 * images d'outils du codex du wiki.
 *
 * Installation : Fichier > Plugins > icône "Charger un plugin depuis un fichier" > choisir ce fichier.
 * Utilisation  : ouvrir les modèles (.json) dans des onglets, puis
 *                Outils > "Rendu Wiki : exporter les modèles ouverts".
 */
(function () {
    const OUTPUT_SIZE = 98;

    // Nom du fichier exporté selon le nom du modèle (sinon : nom du modèle).
    const NAMES = {
        christmassword: 'Epee',
        christmashoe: 'Planteur',
        christmasmace: 'BatonDePousse',
        christmasstaff: 'SceptreBatisseur',
        christmasaxe: 'Hache',
        christmasshovel: 'Pelle',
        pickaxe: 'Pioche',
        fishing_rod: 'CanneAPeche',
    };

    let actionAll, actionCurrent;

    const wait = (ms) => new Promise((r) => setTimeout(r, ms));

    function getFs() {
        try {
            if (typeof requireNativeModule === 'function') return requireNativeModule('fs');
        } catch (e) { /* ignore */ }
        try { return require('fs'); } catch (e) { return null; }
    }

    function getPath() {
        try {
            if (typeof requireNativeModule === 'function') return requireNativeModule('path');
        } catch (e) { /* ignore */ }
        try { return require('path'); } catch (e) { return null; }
    }

    function enterGuiDisplay() {
        if (Modes.options.display && !Modes.display) Modes.options.display.select();
        if (typeof DisplayMode !== 'undefined') {
            if (typeof DisplayMode.loadGUI === 'function') return DisplayMode.loadGUI();
            if (typeof DisplayMode.load === 'function') return DisplayMode.load('gui');
        }
        const btn = document.getElementById('gui');
        if (btn) btn.click();
    }

    function getPreview() {
        if (typeof display_preview !== 'undefined' && display_preview) return display_preview;
        return Preview.selected;
    }

    // Capture le canvas de la vue, recadre au contenu et ajuste en OUTPUT_SIZE x OUTPUT_SIZE.
    // Masque tout ce qui n'est pas le modèle (gizmo, grilles, sélection) le temps du rendu.
    function hideHelpers() {
        const hidden = [];
        const hide = (obj) => {
            if (obj && obj.visible) { obj.visible = false; hidden.push(obj); }
        };
        try { if (typeof unselectAllElements === 'function') unselectAllElements(); } catch (e) { /* ignore */ }
        try { if (typeof unselectAll === 'function') unselectAll(); } catch (e) { /* ignore */ }
        if (typeof Transformer !== 'undefined') hide(Transformer);
        if (typeof three_grid !== 'undefined') hide(three_grid);
        if (typeof Canvas !== 'undefined') {
            ['ground_plane', 'brush_outline', 'outlines', 'pivot_marker', 'gizmos'].forEach((k) => hide(Canvas[k]));
            if (Canvas.side_grids) { hide(Canvas.side_grids.x); hide(Canvas.side_grids.z); }
        }
        if (typeof scene !== 'undefined' && scene.children) {
            scene.traverse((o) => {
                if (o.isGridHelper || o.isAxesHelper || o.name === 'grid_group' || o.name === 'axis_helper') hide(o);
            });
        }
        return () => hidden.forEach((o) => { o.visible = true; });
    }

    function capture(outW = OUTPUT_SIZE, outH = OUTPUT_SIZE, preview = getPreview()) {
        const restore = hideHelpers();
        try {
            preview.render();
            return cropAndFit(preview.canvas, outW, outH);
        } finally {
            restore();
            preview.render();
        }
    }

    function cropAndFit(src, outW, outH) {
        const w = src.width, h = src.height;

        const tmp = document.createElement('canvas');
        tmp.width = w; tmp.height = h;
        const tctx = tmp.getContext('2d');
        tctx.drawImage(src, 0, 0);
        const data = tctx.getImageData(0, 0, w, h).data;

        let minX = w, minY = h, maxX = -1, maxY = -1;
        for (let y = 0; y < h; y++) {
            for (let x = 0; x < w; x++) {
                if (data[(y * w + x) * 4 + 3] > 8) {
                    if (x < minX) minX = x;
                    if (x > maxX) maxX = x;
                    if (y < minY) minY = y;
                    if (y > maxY) maxY = y;
                }
            }
        }
        if (maxX < 0) throw new Error('Rendu vide (aucun pixel visible).');

        const cw = maxX - minX + 1, ch = maxY - minY + 1;
        const scale = Math.min(outW / cw, outH / ch);
        const dw = Math.round(cw * scale), dh = Math.round(ch * scale);

        const out = document.createElement('canvas');
        out.width = outW; out.height = outH;
        const octx = out.getContext('2d');
        octx.imageSmoothingEnabled = true;
        octx.imageSmoothingQuality = 'high';
        octx.drawImage(tmp, minX, minY, cw, ch,
            Math.floor((outW - dw) / 2), Math.floor((outH - dh) / 2), dw, dh);
        return out.toDataURL('image/png');
    }

    function save(dataUrl, name, dir) {
        const fs = getFs(), path = getPath();
        if (fs && path && dir) {
            const file = path.join(dir, name + '.png');
            fs.writeFileSync(file, Buffer.from(dataUrl.split(',')[1], 'base64'));
            return file;
        }
        Blockbench.export({
            type: 'PNG', extensions: ['png'], name: name,
            content: dataUrl, savetype: 'image',
        });
        return name + '.png';
    }

    async function exportProjects(projects) {
        if (!projects.length) {
            Blockbench.showQuickMessage('Aucun modèle ouvert.', 2000);
            return;
        }
        let dir = null;
        if (typeof Blockbench.pickDirectory === 'function') {
            dir = Blockbench.pickDirectory({
                title: 'Dossier où enregistrer les rendus',
                resource_id: 'wiki_render',
            });
            if (!dir) return;
        }
        const done = [];
        for (const project of projects) {
            try {
                if (project !== Project) project.select();
                await wait(400);
                enterGuiDisplay();
                await wait(400);
                const key = (project.name || 'modele').replace(/\.json$/i, '');
                const name = NAMES[key] || key;
                done.push(save(capture(), name, dir));
            } catch (e) {
                console.error('[Rendu Wiki]', e);
                Blockbench.showMessageBox({
                    title: 'Rendu Wiki',
                    message: 'Erreur sur « ' + project.name + ' » : ' + e.message,
                });
            }
        }
        Blockbench.showMessageBox({
            title: 'Rendu Wiki',
            message: done.length + ' rendu(s) exporté(s) :\n' + done.join('\n'),
        });
    }

    // ---------------------------------------------------------------------
    // Armure complète sur armor stand (image "Complet.png", 98x150)
    // ---------------------------------------------------------------------
    const ARMOR_W = 98, ARMOR_H = 150;
    const ARM_ANGLE = 8; // écart des bras (degrés)

    // Pièces d'armure : [nom, couche, from, to, gonflement, uv, miroir, rotation Z, pivot]
    // Coordonnées d'un joueur (pieds en y=0, face avant vers le nord / -z).
    // Le côté droit du personnage est en x positif (à gauche de l'image vue de face).
    const ARMOR_PARTS = [
        ['Casque', 1, [-4, 24, -4], [4, 32, 4], 1.0, [0, 0], false, 0, [0, 24, 0]],
        ['Casque (couche externe)', 1, [-4, 24, -4], [4, 32, 4], 1.5, [32, 0], false, 0, [0, 24, 0]],
        ['Plastron', 1, [-4, 12, -2], [4, 24, 2], 1.0, [16, 16], false, 0, [0, 24, 0]],
        ['Bras droit', 1, [4, 12, -2], [8, 24, 2], 1.0, [40, 16], false, ARM_ANGLE, [5, 22, 0]],
        ['Bras gauche', 1, [-8, 12, -2], [-4, 24, 2], 1.0, [40, 16], true, -ARM_ANGLE, [-5, 22, 0]],
        ['Jambières (taille)', 2, [-4, 12, -2], [4, 24, 2], 0.5, [16, 16], false, 0, [0, 12, 0]],
        ['Jambières droite', 2, [0, 0, -2], [4, 12, 2], 0.5, [0, 16], false, 0, [2, 12, 0]],
        ['Jambières gauche', 2, [-4, 0, -2], [0, 12, 2], 0.5, [0, 16], true, 0, [-2, 12, 0]],
        ['Botte droite', 1, [0, 0, -2], [4, 12, 2], 1.0, [0, 16], false, 0, [2, 12, 0]],
        ['Botte gauche', 1, [-4, 0, -2], [0, 12, 2], 1.0, [0, 16], true, 0, [-2, 12, 0]],
    ];

    function pickLayers() {
        return new Promise((resolve) => {
            Blockbench.import({
                extensions: ['png'], type: 'Textures d\'armure (layer_1.png et layer_2.png)',
                multiple: true, readtype: 'image', resource_id: 'wiki_render_armor',
            }, (files) => {
                const find = (n) => files.find((f) => (f.name || f.path || '').toLowerCase().includes(n));
                resolve({ l1: find('layer_1'), l2: find('layer_2'), files });
            });
        });
    }

    function loadTexture(file, name) {
        return new Promise((resolve) => {
            const tex = new Texture({ name });
            if (file.path && typeof tex.fromPath === 'function') tex.fromPath(file.path);
            else tex.fromDataURL(file.content);
            tex.add(false);
            const t0 = Date.now();
            const check = () => {
                if ((tex.img && tex.img.complete && tex.img.naturalWidth) || Date.now() - t0 > 3000) resolve(tex);
                else setTimeout(check, 50);
            };
            check();
        });
    }

    async function exportArmorStand() {
        const { l1, l2 } = await pickLayers();
        if (!l1) {
            Blockbench.showMessageBox({
                title: 'Rendu Wiki',
                message: 'Sélectionne au moins un fichier contenant « layer_1 » dans son nom (et « layer_2 » pour les jambières).',
            });
            return;
        }

        // Nouveau projet "modèle générique"
        if (typeof newProject === 'function') newProject(Formats.free);
        else new ModelProject({ format: Formats.free }).select();
        await wait(300);
        Project.name = 'Armure complete';
        Project.texture_width = 64;
        Project.texture_height = 32;

        const tex1 = await loadTexture(l1, 'layer_1');
        const tex2 = l2 ? await loadTexture(l2, 'layer_2') : null;
        [tex1, tex2].forEach((t) => {
            if (!t) return;
            if ('uv_width' in t) { t.uv_width = 64; t.uv_height = 32; }
        });

        for (const [name, layer, from, to, inflate, uv, mirror, rotZ, origin] of ARMOR_PARTS) {
            const tex = layer === 1 ? tex1 : tex2;
            if (!tex) continue;
            const cube = new Cube({
                name, from, to, inflate,
                box_uv: true, uv_offset: uv, mirror_uv: mirror,
                rotation: [0, 0, rotZ], origin,
            }).init();
            cube.applyTexture(tex, true);
        }
        Canvas.updateAll();
        await wait(300);

        // Vue de face, orthographique, centrée sur le personnage
        const preview = Preview.selected;
        const preset = { projection: 'orthographic', position: [0, 16, -80], target: [0, 16, 0], zoom: 0.5 };
        if (typeof preview.loadAnglePreset === 'function') preview.loadAnglePreset(preset);
        else {
            if (typeof preview.setProjectionMode === 'function') preview.setProjectionMode(true);
            preview.camera.position.set(0, 16, -80);
            preview.controls.target.set(0, 16, 0);
            preview.camera.lookAt(0, 16, 0);
        }
        await wait(300);

        let dir = null;
        if (typeof Blockbench.pickDirectory === 'function') {
            dir = Blockbench.pickDirectory({ title: 'Dossier où enregistrer Complet.png', resource_id: 'wiki_render' });
            if (!dir) return;
        }
        const file = save(capture(ARMOR_W, ARMOR_H, preview), 'Complet', dir);
        Blockbench.showMessageBox({ title: 'Rendu Wiki', message: 'Rendu exporté :\n' + file });
    }

    let actionArmor;

    BBPlugin.register('wiki_render', {
        title: 'Rendu Wiki Evolucraft',
        author: 'Evolucraft Wiki',
        icon: 'photo_camera',
        description: 'Exporte le rendu GUI des modèles ouverts en 98x98 transparent pour le wiki.',
        version: '1.2.1',
        variant: 'desktop',
        onload() {
            actionAll = new Action('wiki_render_all', {
                name: 'Rendu Wiki : exporter les modèles ouverts',
                icon: 'photo_library',
                click: () => exportProjects(ModelProject.all.slice()),
            });
            actionCurrent = new Action('wiki_render_current', {
                name: 'Rendu Wiki : exporter le modèle actuel',
                icon: 'photo_camera',
                click: () => exportProjects(Project ? [Project] : []),
            });
            actionArmor = new Action('wiki_render_armor', {
                name: 'Rendu Wiki : armure complète sur armor stand',
                icon: 'accessibility',
                click: () => exportArmorStand().catch((e) => {
                    console.error('[Rendu Wiki]', e);
                    Blockbench.showMessageBox({ title: 'Rendu Wiki', message: 'Erreur : ' + e.message });
                }),
            });
            MenuBar.addAction(actionAll, 'tools');
            MenuBar.addAction(actionCurrent, 'tools');
            MenuBar.addAction(actionArmor, 'tools');
        },
        onunload() {
            actionAll.delete();
            actionCurrent.delete();
            actionArmor.delete();
        },
    });
})();
