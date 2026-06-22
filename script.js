// GLOBAL STATE & HISTORY ENGINE
        let maxZIndex = 10;
        let currentMode = 'drawing'; 
        let activeReportSlot = null; 
        let activeSignoffSigBox = null; 
        let modalConfirmAction = null; 
        let manualZoom = false;
        
        let isLinkMode = false;
        let linkStartNodeId = null;
        let hoverTimer = null;
        let activeLinkPath = null;
        
        let isMarquee = false;
        let marqueeFrame = null;
        
        const MAX_HISTORY = 40;
        let stateHistory = [];
        let historyIndex = -1;
        let isRestoring = false;
        let leftBlockObserver = null;

        function updateUndoRedoUI() {
            const undoBtn = document.getElementById('undo-btn');
            const redoBtn = document.getElementById('redo-btn');
            
            if (historyIndex > 0) undoBtn.classList.remove('disabled');
            else undoBtn.classList.add('disabled');
            
            if (historyIndex < stateHistory.length - 1) redoBtn.classList.remove('disabled');
            else redoBtn.classList.add('disabled');
        }

        function saveState() {
            if (isRestoring) return;
            
            if (historyIndex < stateHistory.length - 1) {
                stateHistory = stateHistory.slice(0, historyIndex + 1);
            }

            const state = {
                drawing: document.getElementById('drawing-pages-wrapper').innerHTML,
                report: document.getElementById('report-pages-wrapper').innerHTML,
                paper: document.getElementById('paper-size-select').value,
                maxZ: maxZIndex
            };

            stateHistory.push(state);
            if (stateHistory.length > MAX_HISTORY) {
                stateHistory.shift();
            } else {
                historyIndex++;
            }
            updateUndoRedoUI();
        }

        function undo() {
            if (historyIndex > 0) {
                historyIndex--;
                restoreState(historyIndex);
            }
        }

        function redo() {
            if (historyIndex < stateHistory.length - 1) {
                historyIndex++;
                restoreState(historyIndex);
            }
        }

        function restoreState(index) {
            isRestoring = true;
            const state = stateHistory[index];
            
            document.getElementById('drawing-pages-wrapper').innerHTML = state.drawing;
            document.getElementById('report-pages-wrapper').innerHTML = state.report;
            document.getElementById('paper-size-select').value = state.paper;
            maxZIndex = state.maxZ || 10;
            
            changePaperSize(true);
            attachResizeObserver();
            updatePageDeleteButtons();
            updateUndoRedoUI();
            
            document.querySelectorAll('.connection-canvas path').forEach(path => {
                path.onclick = function(e) {
                    if (!isLinkMode) {
                        activeLinkPath = this;
                        document.getElementById('link-config-modal').style.display = 'flex';
                    }
                };
            });
            
            isRestoring = false;
        }
        
        document.addEventListener('input', function(e) {
            if (e.target.hasAttribute('contenteditable')) adjustFontSize(e.target);
        });

        document.addEventListener('focusout', function(e) {
            if (e.target.hasAttribute('contenteditable')) saveState();
        });

        // Unified Drag & Selection Engine
        let activeDrag = null;

        function clearSelection() {
            document.querySelectorAll('.network-node.selected').forEach(n => n.classList.remove('selected'));
        }

        function getWrapperScale() {
            let scale = 1;
            const wrapperId = currentMode === 'drawing' ? 'drawing-pages-wrapper' : 'report-pages-wrapper';
            const wrapper = document.getElementById(wrapperId);
            if (wrapper && wrapper.style.transform) {
                const match = wrapper.style.transform.match(/scale\(([^)]+)\)/);
                if (match) scale = parseFloat(match[1]);
            }
            return scale;
        }

        document.addEventListener('mousedown', function(e) {
            if (e.target.classList.contains('delete-btn') || 
                e.target.classList.contains('delete-frame-btn') || 
                e.target.classList.contains('signoff-sig-delete') ||
                e.target.classList.contains('delete-remarks-btn') ||
                e.target.classList.contains('delete-signatory-btn') ||
                e.target.classList.contains('delete-node-btn')) return;

            let target = e.target.closest('.diagram-wrapper') ||
                         e.target.closest('.report-img-wrapper') ||
                         e.target.closest('.signature-wrapper') ||
                         e.target.closest('.report-sig-wrapper') ||
                         e.target.closest('.network-node');

            if (!target) {
                // Marquee Setup
                if (e.target.closest('.diagram-area') && !isLinkMode) {
                    isMarquee = true;
                    marqueeFrame = e.target.closest('.drawing-frame');
                    
                    if (!e.shiftKey) clearSelection();
                    
                    let mBox = marqueeFrame.querySelector('.marquee-selection');
                    if (!mBox) {
                        mBox = document.createElement('div');
                        mBox.className = 'marquee-selection';
                        marqueeFrame.appendChild(mBox);
                    }
                    
                    let scale = getWrapperScale();
                    let frameRect = marqueeFrame.getBoundingClientRect();
                    
                    mBox.dataset.startX = (e.clientX - frameRect.left) / scale;
                    mBox.dataset.startY = (e.clientY - frameRect.top) / scale;
                    
                    mBox.style.left = mBox.dataset.startX + 'px';
                    mBox.style.top = mBox.dataset.startY + 'px';
                    mBox.style.width = '0px';
                    mBox.style.height = '0px';
                    mBox.style.display = 'block';
                    
                    e.preventDefault();
                } else if (e.target.closest('.diagram-area')) {
                    if (!e.shiftKey) clearSelection();
                }
                return;
            }

            let type = '';
            if (target.classList.contains('signature-wrapper')) type = 'signature';
            else if (target.classList.contains('diagram-wrapper')) type = 'diagram';
            else if (target.classList.contains('report-img-wrapper')) type = 'report';
            else if (target.classList.contains('report-sig-wrapper')) type = 'report-sig';
            else if (target.classList.contains('network-node')) {
                if (isLinkMode && (e.target.closest('.node-icon') || e.target.closest('.node-label.text-only'))) return; 
                type = 'network-node';
            }

            let action = 'drag';
            let corner = '';
            if (e.target.classList.contains('resize-handle')) {
                action = 'resize';
                corner = e.target.dataset.corner;
            } else if (type === 'signature' || type === 'report-sig') {
                const rect = target.getBoundingClientRect();
                if (e.clientX > rect.right - 20 && e.clientY > rect.bottom - 20) return; 
            }

            if (type !== 'network-node' || e.target.closest('.node-icon') || e.target.closest('.node-label.text-only')) {
                e.preventDefault(); 
            }

            if (type === 'diagram' || type === 'report-sig' || type === 'network-node') {
                maxZIndex++;
                target.style.zIndex = maxZIndex;
            }

            activeDrag = {
                target: target,
                type: type,
                action: action,
                corner: corner,
                startX: e.clientX,
                startY: e.clientY,
                initLeft: target.offsetLeft,
                initTop: target.offsetTop,
                initWidth: target.offsetWidth,
                initHeight: target.offsetHeight,
                aspect: parseFloat(target.dataset.aspect) || (target.offsetWidth / target.offsetHeight)
            };

            // Group Selection Binding
            if (type === 'network-node' && action === 'drag') {
                let nodeEl = target;
                if (!nodeEl.classList.contains('selected')) {
                    if (!e.shiftKey) clearSelection();
                    nodeEl.classList.add('selected');
                } else {
                    if (e.shiftKey) {
                        nodeEl.classList.remove('selected');
                        activeDrag = null;
                        return; 
                    }
                }
                
                let selectedEls = document.querySelectorAll('.network-node.selected');
                let dragNodes = [];
                selectedEls.forEach(el => {
                    dragNodes.push({
                        id: el.id,
                        el: el,
                        initLeft: el.offsetLeft,
                        initTop: el.offsetTop
                    });
                });
                activeDrag.nodes = dragNodes;
            }
        });

        document.addEventListener('mousemove', function(e) {
            if (isMarquee && marqueeFrame) {
                let scale = getWrapperScale();
                let frameRect = marqueeFrame.getBoundingClientRect();
                let currX = (e.clientX - frameRect.left) / scale;
                let currY = (e.clientY - frameRect.top) / scale;
                
                let mBox = marqueeFrame.querySelector('.marquee-selection');
                let startX = parseFloat(mBox.dataset.startX);
                let startY = parseFloat(mBox.dataset.startY);
                
                let left = Math.min(startX, currX);
                let top = Math.min(startY, currY);
                let width = Math.abs(currX - startX);
                let height = Math.abs(currY - startY);
                
                mBox.style.left = left + 'px';
                mBox.style.top = top + 'px';
                mBox.style.width = width + 'px';
                mBox.style.height = height + 'px';
                
                let nodes = marqueeFrame.querySelectorAll('.network-node');
                let netLayer = marqueeFrame.querySelector('.network-layer');
                let netScale = 1;
                if (netLayer && netLayer.style.transform) {
                    let match = netLayer.style.transform.match(/scale\(([^)]+)\)/);
                    if (match) netScale = parseFloat(match[1]);
                }
                
                nodes.forEach(n => {
                    let nx = n.offsetLeft * netScale;
                    let ny = n.offsetTop * netScale;
                    let nw = n.offsetWidth * netScale;
                    let nh = n.offsetHeight * netScale;
                    
                    if (nx < left + width && nx + nw > left && ny < top + height && ny + nh > top) {
                        n.classList.add('selected');
                    } else {
                        if (!e.shiftKey) n.classList.remove('selected');
                    }
                });
                return;
            }

            if (!activeDrag) return;
            const dx = e.clientX - activeDrag.startX;
            const dy = e.clientY - activeDrag.startY;
            let el = activeDrag.target;

            let scale = getWrapperScale();
            let netScale = 1;

            if (activeDrag.type === 'network-node') {
                const netLayer = el.closest('.network-layer');
                if (netLayer && netLayer.style.transform) {
                    const match = netLayer.style.transform.match(/scale\(([^)]+)\)/);
                    if (match) netScale = parseFloat(match[1]);
                }
            }

            const scaledDx = dx / (scale * netScale);
            const scaledDy = dy / (scale * netScale);

            if (activeDrag.action === 'drag') {
                if (activeDrag.type === 'network-node' && activeDrag.nodes) {
                    activeDrag.nodes.forEach(n => {
                        n.el.style.left = (n.initLeft + scaledDx) + 'px';
                        n.el.style.top = (n.initTop + scaledDy) + 'px';
                        updateNetworkLinks(n.id);
                    });
                } else {
                    el.style.left = (activeDrag.initLeft + scaledDx) + 'px';
                    el.style.top = (activeDrag.initTop + scaledDy) + 'px';
                }
            } else if (activeDrag.action === 'resize') {
                let newWidth = activeDrag.initWidth;
                let newHeight = activeDrag.initHeight;
                let newLeft = activeDrag.initLeft;
                let newTop = activeDrag.initTop;

                if (activeDrag.corner === 'se') {
                    newWidth = activeDrag.initWidth + scaledDx;
                } else if (activeDrag.corner === 'sw') {
                    newWidth = activeDrag.initWidth - scaledDx;
                    newLeft = activeDrag.initLeft + scaledDx;
                } else if (activeDrag.corner === 'ne') {
                    newWidth = activeDrag.initWidth + scaledDx;
                } else if (activeDrag.corner === 'nw') {
                    newWidth = activeDrag.initWidth - scaledDx;
                    newLeft = activeDrag.initLeft + scaledDx;
                }

                if (activeDrag.type === 'diagram' || activeDrag.type === 'report-sig' || activeDrag.type === 'signature') {
                    if (newWidth >= 50) {
                        newHeight = newWidth / activeDrag.aspect;
                        if (activeDrag.corner === 'ne' || activeDrag.corner === 'nw') {
                            newTop = activeDrag.initTop - (newHeight - activeDrag.initHeight);
                        }
                        el.style.width = newWidth + 'px';
                        el.style.height = newHeight + 'px';
                        el.style.left = newLeft + 'px';
                        el.style.top = newTop + 'px';
                    }
                } else if (activeDrag.type === 'report') {
                    if (newWidth >= 20) {
                        newHeight = newWidth / activeDrag.aspect;
                        if (activeDrag.corner === 'ne' || activeDrag.corner === 'nw') {
                            newTop = activeDrag.initTop - (newHeight - activeDrag.initHeight);
                        }
                        el.style.width = newWidth + 'px';
                        el.style.height = newHeight + 'px';
                        el.style.left = newLeft + 'px';
                        el.style.top = newTop + 'px';
                    }
                }
            }
        });

        document.addEventListener('mouseup', function(e) {
            if (isMarquee) {
                isMarquee = false;
                if (marqueeFrame) {
                    let mBox = marqueeFrame.querySelector('.marquee-selection');
                    if (mBox) mBox.style.display = 'none';
                }
                saveState();
                return;
            }

            if (activeDrag) {
                activeDrag = null;
                saveState();
            } else if (e.target.closest('.left-block') || e.target.closest('.signature-wrapper')) {
                saveState();
            }
        });

        function showModal(title, text, confirmText, action) {
            document.getElementById('custom-confirm-modal').style.display = 'flex';
            document.getElementById('modal-title').innerText = title;
            document.getElementById('modal-text').innerText = text;
            document.getElementById('modal-confirm-btn').innerText = confirmText;
            modalConfirmAction = action;
        }

        function executeModalAction(proceed) {
            document.getElementById('custom-confirm-modal').style.display = 'none';
            if (proceed && modalConfirmAction) {
                modalConfirmAction();
            }
            modalConfirmAction = null;
        }

        function showToast(message) {
            const toast = document.getElementById('custom-toast');
            document.getElementById('toast-message').innerText = message;
            toast.style.display = 'flex';
            setTimeout(() => { toast.style.display = 'none'; }, 4500);
        }

        function zoom(delta) {
            manualZoom = true;
            const wrapperId = currentMode === 'drawing' ? 'drawing-pages-wrapper' : 'report-pages-wrapper';
            const wrapper = document.getElementById(wrapperId);
            if (!wrapper) return;
            
            let currentScale = 1;
            if (wrapper.style.transform) {
                const match = wrapper.style.transform.match(/scale\(([^)]+)\)/);
                if (match) currentScale = parseFloat(match[1]);
            }
            
            const newScale = Math.max(0.1, Math.min(3, currentScale + delta));
            wrapper.style.transform = `scale(${newScale})`;
            wrapper.style.transformOrigin = 'top center';
        }

        function resetZoom() {
            manualZoom = false;
            fitToScreen();
        }

        function toggleFullscreen() {
            if (!document.fullscreenElement) {
                document.documentElement.requestFullscreen().catch(err => {
                    showToast("Error attempting to enable fullscreen.");
                });
            } else {
                if (document.exitFullscreen) {
                    document.exitFullscreen();
                }
            }
        }

        function switchWorkspace(mode) {
            currentMode = mode;
            manualZoom = false;
            document.querySelectorAll('.workspace-tab').forEach(t => t.classList.remove('active'));
            document.getElementById('tab-' + mode).classList.add('active');

            if (mode === 'drawing') {
                document.getElementById('drawing-pages-wrapper').style.display = 'flex';
                document.getElementById('report-pages-wrapper').style.display = 'none';
                document.getElementById('menu-presets').style.display = 'block';
                document.getElementById('menu-view').style.display = 'block';
                document.getElementById('paper-controls-wrapper').style.display = 'flex';
                document.getElementById('control-tip-1').innerText = 'Click any text to customize details.';
            } else {
                document.getElementById('drawing-pages-wrapper').style.display = 'none';
                document.getElementById('report-pages-wrapper').style.display = 'flex';
                document.getElementById('menu-presets').style.display = 'none';
                document.getElementById('menu-view').style.display = 'none';
                document.getElementById('paper-controls-wrapper').style.display = 'none';
                document.getElementById('control-tip-1').innerText = 'Click any text to customize details.';
                toggleNetworkPalette(false);
            }
            fitToScreen();
        }

        function fitToScreen() {
            if (manualZoom) return;
            const wrapper = document.getElementById('workspace-wrapper');
            const padding = 60; 
            
            if (currentMode === 'drawing') {
                const dWrapper = document.getElementById('drawing-pages-wrapper');
                if (!dWrapper) return;
                const page = dWrapper.querySelector('.drawing-page');
                if (!page) return;
                
                const wWidth = wrapper.clientWidth - padding;
                const scale = wWidth < page.offsetWidth ? (wWidth / page.offsetWidth) : 1;
                dWrapper.style.transform = `scale(${scale})`;
            } else {
                const rWrapper = document.getElementById('report-pages-wrapper');
                if (!rWrapper) return;
                const wWidth = wrapper.clientWidth - padding;
                const scale = wWidth < 793 ? (wWidth / 793) : 1;
                rWrapper.style.transform = `scale(${scale})`;
            }
        }

        function getPaperDimensions(size) {
            switch(size) {
                case 'a3': return [1587, 1123];
                case 'letter': return [1056, 816];
                case 'a4': default: return [1122, 793];
            }
        }

        function changePaperSize(skipSave = false) {
            const size = document.getElementById('paper-size-select').value;
            const dims = getPaperDimensions(size);
            document.querySelectorAll('.drawing-page').forEach(page => {
                page.style.width = dims[0] + 'px';
                page.style.height = dims[1] + 'px';
            });
            fitToScreen();
            document.querySelectorAll('[contenteditable="true"]').forEach(el => adjustFontSize(el));
            if (!skipSave) saveState();
        }

        function deleteDrawingPage(pageId) {
            const pages = document.querySelectorAll('.drawing-page');
            if (pages.length <= 1) {
                showToast("Cannot delete the only remaining drawing page.");
                return;
            }
            showModal("Delete Drawing Page", "Are you sure you want to permanently remove this drawing page and all its assets?", "Remove Page", () => {
                const page = document.getElementById(pageId);
                if (page) {
                    page.remove();
                    updatePageDeleteButtons();
                    saveState();
                }
            });
        }

        function deleteReportPage(pageId) {
            const pages = document.querySelectorAll('.report-page');
            if (pages.length <= 1) {
                showToast("Cannot delete the only remaining report page.");
                return;
            }
            const page = document.getElementById(pageId);
            if (!page) return;

            const isSignoff = page.classList.contains('signoff-page');
            const modalTitle = isSignoff ? "Delete Sign-off Sheet" : "Delete Report Page";
            const modalText = isSignoff 
                ? "Are you sure you want to remove the project sign-off and approval sheet?" 
                : "Are you sure you want to permanently remove this page and all its photos?";
            
            showModal(modalTitle, modalText, "Remove Page", () => {
                page.remove();
                updatePageDeleteButtons();
                saveState();
            });
        }

        function updatePageDeleteButtons() {
            const drawingPages = document.querySelectorAll('.drawing-page');
            drawingPages.forEach(page => {
                const delBtn = page.querySelector('.delete-page-btn');
                if (delBtn) {
                    delBtn.style.display = drawingPages.length > 1 ? 'block' : 'none';
                }
            });

            const reportPages = document.querySelectorAll('.report-page');
            reportPages.forEach(page => {
                const delBtn = page.querySelector('.delete-page-btn');
                if (delBtn) {
                    delBtn.style.display = reportPages.length > 1 ? 'block' : 'none';
                }
            });
        }

        function addDrawingPage() {
            const wrapper = document.getElementById('drawing-pages-wrapper');
            const firstPage = document.querySelector('.drawing-page');
            const newPage = firstPage.cloneNode(true); 
            const newId = 'drawing-page-' + Date.now();
            newPage.id = newId;
            
            newPage.querySelectorAll('[id]').forEach(el => {
                const oldId = el.id;
                const newIdAttr = oldId + '-' + Date.now();
                el.id = newIdAttr;
                
                if (el.classList.contains('signature-cell')) el.setAttribute('onclick', `document.getElementById('signature-upload').click()`);
                if (el.classList.contains('logo-section')) el.setAttribute('onclick', `document.getElementById('logo-upload').click()`);
                if (el.classList.contains('delete-btn') && oldId.includes('signature-img')) {
                    el.setAttribute('onclick', `deleteImage(event, '${newIdAttr}', '${newIdAttr.replace('img', 'hint')}', '${newIdAttr.replace('img', 'wrapper')}')`);
                }
                if (el.classList.contains('delete-btn') && oldId.includes('logo-img')) {
                    el.setAttribute('onclick', `deleteImage(event, '${newIdAttr}', '${newIdAttr.replace('img', 'hint')}', '${newIdAttr.replace('img', 'container')}')`);
                }
            });

            const delBtn = newPage.querySelector('.delete-page-btn');
            if (delBtn) {
                delBtn.setAttribute('onclick', `deleteDrawingPage('${newId}')`);
            }

            newPage.querySelectorAll('.diagram-wrapper').forEach(el => el.remove());
            
            let netLayer = newPage.querySelector('.network-layer');
            if (netLayer) {
                netLayer.querySelectorAll('.network-node').forEach(el => el.remove());
                let svgCanvas = netLayer.querySelector('.connection-canvas');
                if (svgCanvas) svgCanvas.innerHTML = '';
            }
            
            let marqueeBox = newPage.querySelector('.marquee-selection');
            if(marqueeBox) marqueeBox.remove();
            
            newPage.querySelectorAll('.diagram-hint').forEach(hint => hint.style.display = 'block');

            const actionContainer = document.getElementById('drawing-actions-container');
            wrapper.insertBefore(newPage, actionContainer);
            
            changePaperSize(true);
            updatePageDeleteButtons();
            saveState();
        }

        function toggleNetworkPalette(show) {
            const palette = document.getElementById('network-palette');
            if (show === undefined) {
                palette.style.display = palette.style.display === 'none' ? 'flex' : 'none';
            } else {
                palette.style.display = show ? 'flex' : 'none';
            }
            if (palette.style.display === 'none' && isLinkMode) {
                toggleLinkMode();
            }
        }

        function toggleLinkMode() {
            isLinkMode = !isLinkMode;
            document.getElementById('btn-link-mode').classList.toggle('active', isLinkMode);
            document.getElementById('workspace-wrapper').style.cursor = isLinkMode ? 'crosshair' : '';
            if (linkStartNodeId) {
                const sn = document.getElementById(linkStartNodeId);
                if (sn) {
                    const icon = sn.querySelector('.node-icon') || sn.querySelector('.node-label.text-only');
                    if (icon) {
                        icon.style.borderColor = '';
                        icon.style.boxShadow = '';
                    }
                }
            }
            linkStartNodeId = null;
        }

        function ensureNetworkLayer(frame) {
            let layer = frame.querySelector('.network-layer');
            if (!layer) {
                layer = document.createElement('div');
                layer.className = 'network-layer';
                layer.style.cssText = 'position: absolute; top: 0; left: 0; width: 100%; height: 100%; z-index: 3; transform: scale(1); transform-origin: center center;';
                
                let canvas = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
                canvas.setAttribute('class', 'connection-canvas');
                canvas.style.cssText = 'position: absolute; top: 0; left: 0; width: 100%; height: 100%; pointer-events: none; overflow: visible;';
                layer.appendChild(canvas);
                
                let diag = frame.querySelector('.diagram-area');
                if (diag) diag.after(layer);
                else frame.appendChild(layer);
            }
            return layer;
        }

        function scaleTopology(delta) {
            let frame = getVisibleDrawingFrame();
            let layer = ensureNetworkLayer(frame);
            
            let currentScale = 1;
            if (layer.style.transform) {
                 let match = layer.style.transform.match(/scale\(([^)]+)\)/);
                 if (match) currentScale = parseFloat(match[1]);
            }
            
            let newScale = Math.max(0.3, Math.min(3, currentScale + delta));
            layer.style.transform = `scale(${newScale})`;
            saveState();
        }

        function handleCustomNodeUpload(event) {
            const file = event.target.files[0];
            if (file) {
                const reader = new FileReader();
                reader.onload = function(e) { 
                    addNetworkNode('custom', e.target.result); 
                }
                reader.readAsDataURL(file);
            }
            event.target.value = '';
        }

        function getNetworkSvg(type, customImgData = null) {
            if (type === 'custom' && customImgData) {
                return `<img src="${customImgData}" style="width:100%;height:100%;object-fit:contain;pointer-events:none;">`;
            }
            switch(type) {
                case 'router': return `<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="10" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 6v4m0 0l-2-2m2 2l2-2M12 18v-4m0 0l-2 2m2-2l2 2M6 12h4m0 0l-2-2m2 2l-2 2M18 12h-4m0 0l2-2m-2 2l2 2" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
                case 'switch': return `<svg viewBox="0 0 24 24"><rect x="2" y="6" width="20" height="12" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M6 10h12m0 0l-2-2m2 2l-2 2M18 14H6m0 0l2-2m-2 2l2 2" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
                case 'firewall': return `<svg viewBox="0 0 24 24"><path d="M3 4h18v16H3z" fill="none" stroke="currentColor" stroke-width="2"/><path d="M3 8h18M3 12h18M3 16h18M8 4v4M16 4v4M12 8v4M6 12v4M18 12v4M10 16v4" stroke="currentColor" stroke-width="2"/></svg>`;
                case 'server': return `<svg viewBox="0 0 24 24"><rect x="4" y="2" width="16" height="20" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M4 8h16M4 16h16M8 5h.01M8 12h.01M8 19h.01M12 5h4M12 12h4M12 19h4" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>`;
                case 'ap': return `<svg viewBox="0 0 24 24"><path d="M12 18h.01M8.5 14.5a5 5 0 017 0M6 12a8.5 8.5 0 0112 0M3.5 9.5a12 12 0 0117 0" stroke="currentColor" stroke-width="2" stroke-linecap="round" fill="none"/></svg>`;
                case 'cloud': return `<svg viewBox="0 0 24 24"><path d="M17.5 19H9a7 7 0 116.71-9h1.79a4.5 4.5 0 110 9z" fill="none" stroke="currentColor" stroke-width="2"/></svg>`;
                case 'pc': return `<svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="12" rx="1" fill="none" stroke="currentColor" stroke-width="2"/><path d="M8 20h8M12 16v4" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>`;
                case 'leo': return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M2 12h20"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/></svg>`;
                case 'camera': return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8v8"/><path d="M4 12h4l3-3h7a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2h-7l-3-3H4"/><circle cx="16" cy="12" r="2"/></svg>`;
                case 'nvr': return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="8" width="20" height="8" rx="2"/><circle cx="17" cy="12" r="1.5"/><path d="M6 12h4"/></svg>`;
                case 'monitor': return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8"/><path d="M12 17v4"/></svg>`;
                default: return ``;
            }
        }

        function startHoverTimer(e, nodeId) {
            if (activeDrag || isLinkMode) return; 
            
            let target = e.currentTarget;
            target.style.boxShadow = '0 0 0 2px rgba(16, 185, 129, 0.4)';
            target.style.borderColor = '#10b981';

            hoverTimer = setTimeout(() => {
                if (!isLinkMode) {
                    toggleLinkMode();
                    startNodeLink({ stopPropagation: ()=>{}, preventDefault: ()=>{} }, nodeId);
                    showToast("Link Mode auto-activated!");
                }
            }, 2000);
        }

        function cancelHoverTimer(e) {
            if (hoverTimer) clearTimeout(hoverTimer);
            const nodeId = e.currentTarget.closest('.network-node').id;
            if (linkStartNodeId !== nodeId) {
                e.currentTarget.style.boxShadow = '';
                e.currentTarget.style.borderColor = 'transparent';
            }
        }

        function addNetworkNode(type, customImgData = null) {
            let frame = getVisibleDrawingFrame();
            let layer = ensureNetworkLayer(frame);
            
            let nodeId = 'node-' + Date.now();
            let svgStr = getNetworkSvg(type, customImgData);
            let labelMap = { 
                'router': 'Router', 'switch': 'Switch', 'firewall': 'Firewall', 'server': 'Server', 
                'ap': 'Wireless AP', 'cloud': 'Cloud / WAN', 'pc': 'Workstation', 'leo': 'LEO Kit', 
                'text': 'Enter Text', 'custom': 'Custom Node',
                'camera': 'IP Camera', 'nvr': 'NVR Unit', 'monitor': 'Monitor'
            };
            
            let offsetX = Math.floor(Math.random() * 50);
            let offsetY = Math.floor(Math.random() * 50);

            let contentHtml = '';
            if (type === 'text') {
                contentHtml = `
                    <div class="node-label text-only" contenteditable="true" onmousedown="startNodeLink(event, '${nodeId}')" onmouseenter="startHoverTimer(event, '${nodeId}')" onmouseleave="cancelHoverTimer(event)" title="Drag to move. Hover 2s to quick-link.">${labelMap[type]}</div>
                `;
            } else {
                contentHtml = `
                    <div class="node-icon" onmousedown="startNodeLink(event, '${nodeId}')" onmouseenter="startHoverTimer(event, '${nodeId}')" onmouseleave="cancelHoverTimer(event)" title="Drag to move. Hover 2s to quick-link.">${svgStr}</div>
                    <div class="node-label" contenteditable="true">${labelMap[type]}</div>
                `;
            }

            let html = `
                <div class="network-node" id="${nodeId}" data-type="${type}" style="left: ${200 + offsetX}px; top: ${150 + offsetY}px;">
                    <div class="delete-btn delete-node-btn" onclick="deleteNetworkNode(event, '${nodeId}')" title="Remove Node">✕</div>
                    ${contentHtml}
                </div>
            `;
            
            let temp = document.createElement('div');
            temp.innerHTML = html.trim();
            layer.appendChild(temp.firstChild);
            
            const hint = frame.querySelector('.diagram-hint');
            if (hint) hint.style.display = 'none';

            saveState();
        }

        function deleteNetworkNode(e, nodeId) {
            e.stopPropagation();
            let node = document.getElementById(nodeId);
            if (!node) return;
            let isSelected = node.classList.contains('selected');
            
            showModal("Remove Node", isSelected ? "Remove all selected network nodes and connections?" : "Remove this network node and its connections?", "Remove", () => {
                if (isSelected) {
                    document.querySelectorAll('.network-node.selected').forEach(n => {
                        let id = n.id;
                        let layer = n.closest('.network-layer');
                        n.remove();
                        if (layer) layer.querySelectorAll(`path[data-start="${id}"], path[data-end="${id}"]`).forEach(l => l.remove());
                    });
                } else {
                    let layer = node.closest('.network-layer');
                    node.remove();
                    if (layer) layer.querySelectorAll(`path[data-start="${nodeId}"], path[data-end="${nodeId}"]`).forEach(l => l.remove());
                }
                saveState();
            });
        }

        function startNodeLink(e, nodeId) {
            if (!isLinkMode) return;
            if (e && e.stopPropagation) {
                e.stopPropagation(); 
                e.preventDefault();
            }
            
            const icon = document.getElementById(nodeId).querySelector('.node-icon') || document.getElementById(nodeId).querySelector('.node-label.text-only');

            if (!linkStartNodeId) {
                linkStartNodeId = nodeId;
                icon.style.borderColor = '#10b981';
                icon.style.boxShadow = '0 0 0 2px rgba(16, 185, 129, 0.4)';
            } else {
                if (linkStartNodeId !== nodeId) {
                    createNetworkLink(linkStartNodeId, nodeId);
                }
                const sn = document.getElementById(linkStartNodeId);
                if (sn) {
                    const snIcon = sn.querySelector('.node-icon') || sn.querySelector('.node-label.text-only');
                    if (snIcon) {
                        snIcon.style.borderColor = 'transparent';
                        snIcon.style.boxShadow = '';
                    }
                }
                
                icon.style.borderColor = 'transparent';
                icon.style.boxShadow = '';
                
                if (isLinkMode) toggleLinkMode();
                saveState();
            }
        }

        function generateSmoothPath(x1, y1, x2, y2, gap = 24) {
            let dx = x2 - x1;
            let dy = y2 - y1;
            let absDx = Math.abs(dx);
            let absDy = Math.abs(dy);

            let nx1 = x1, ny1 = y1, nx2 = x2, ny2 = y2;
            let safeGapX = Math.min(gap, absDx / 2);
            let safeGapY = Math.min(gap, absDy / 2);

            if (absDx > absDy) {
                nx1 += (dx > 0 ? safeGapX : -safeGapX);
                nx2 -= (dx > 0 ? safeGapX : -safeGapX);
                let midX = (nx1 + nx2) / 2;
                return `M ${nx1} ${ny1} C ${midX} ${ny1}, ${midX} ${ny2}, ${nx2} ${ny2}`;
            } else {
                ny1 += (dy > 0 ? safeGapY : -safeGapY);
                ny2 -= (dy > 0 ? safeGapY : -safeGapY);
                let midY = (ny1 + ny2) / 2;
                return `M ${nx1} ${ny1} C ${nx1} ${midY}, ${nx2} ${midY}, ${nx2} ${ny2}`;
            }
        }
        
        function getNodeCenter(node) {
            let icon = node.querySelector('.node-icon') || node.querySelector('.node-label.text-only');
            let cx = node.offsetLeft + (node.offsetWidth / 2);
            let cy = node.offsetTop + icon.offsetTop + (icon.offsetHeight / 2);
            return { x: cx, y: cy };
        }

        function applyPathStyle(path, style) {
            path.setAttribute('data-style', style);
            if (style === 'cat6') {
                path.setAttribute('stroke', '#1e293b');
                path.setAttribute('stroke-width', '2.5');
                path.setAttribute('stroke-dasharray', 'none');
            } else if (style === 'fiber') {
                path.setAttribute('stroke', '#f59e0b');
                path.setAttribute('stroke-width', '3.5');
                path.setAttribute('stroke-dasharray', 'none');
            } else if (style === 'wireless') {
                path.setAttribute('stroke', '#94a3b8');
                path.setAttribute('stroke-width', '2.5');
                path.setAttribute('stroke-dasharray', '6,6');
            }
        }

        function createNetworkLink(id1, id2) {
            let n1 = document.getElementById(id1);
            let n2 = document.getElementById(id2);
            if (!n1 || !n2) return;
            
            let layer1 = n1.closest('.network-layer');
            let layer2 = n2.closest('.network-layer');
            if (layer1 !== layer2 || !layer1) return;

            let existing = layer1.querySelectorAll(`path[data-start="${id1}"][data-end="${id2}"], path[data-start="${id2}"][data-end="${id1}"]`);
            if (existing.length > 0) return;

            let svgCanvas = layer1.querySelector('.connection-canvas');
            let linkId = 'link-' + Date.now();
            
            let c1 = getNodeCenter(n1);
            let c2 = getNodeCenter(n2);

            let path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
            path.setAttribute('id', linkId);
            path.setAttribute('d', generateSmoothPath(c1.x, c1.y, c2.x, c2.y));
            path.setAttribute('fill', 'none');
            path.setAttribute('data-start', id1);
            path.setAttribute('data-end', id2);
            path.style.pointerEvents = 'visibleStroke';
            path.style.cursor = 'pointer';
            
            let type1 = n1.dataset.type;
            let type2 = n2.dataset.type;
            let linkStyle = 'cat6';
            if (type1 === 'cloud' || type2 === 'cloud' || type1 === 'leo' || type2 === 'leo' || type1 === 'ap' || type2 === 'ap') linkStyle = 'wireless';
            applyPathStyle(path, linkStyle);
            
            path.onclick = function(e) {
                if (!isLinkMode) {
                    activeLinkPath = this;
                    document.getElementById('link-config-modal').style.display = 'flex';
                }
            };

            svgCanvas.appendChild(path);
        }

        function updateNetworkLinks(nodeId) {
            let node = document.getElementById(nodeId);
            if (!node) return;
            let layer = node.closest('.network-layer');
            if (!layer) return;
            
            let paths = layer.querySelectorAll(`path[data-start="${nodeId}"], path[data-end="${nodeId}"]`);
            paths.forEach(p => {
                let sId = p.getAttribute('data-start');
                let eId = p.getAttribute('data-end');
                let sn = document.getElementById(sId);
                let en = document.getElementById(eId);
                if (sn && en) {
                    let c1 = getNodeCenter(sn);
                    let c2 = getNodeCenter(en);
                    p.setAttribute('d', generateSmoothPath(c1.x, c1.y, c2.x, c2.y));
                }
            });
        }
        
        function updateLinkStyle(style) {
            if (activeLinkPath) {
                applyPathStyle(activeLinkPath, style);
                document.getElementById('link-config-modal').style.display = 'none';
                activeLinkPath = null;
                saveState();
            }
        }
        
        function deleteActiveLink() {
            if (activeLinkPath) {
                activeLinkPath.remove();
                document.getElementById('link-config-modal').style.display = 'none';
                activeLinkPath = null;
                saveState();
            }
        }

        function triggerDynamicUpload(event, slot) {
            if (event.target.classList.contains('delete-btn') || 
                event.target.classList.contains('delete-frame-btn') || 
                event.target.hasAttribute('contenteditable') || 
                event.target.classList.contains('resize-handle') ||
                slot.classList.contains('has-image')) return;
            activeReportSlot = slot;
            document.getElementById('dynamic-report-upload').click();
        }

        function handleDynamicUpload(event) {
            const file = event.target.files[0];
            if (file && activeReportSlot) {
                const reader = new FileReader();
                reader.onload = function(e) {
                    const wrapper = activeReportSlot.querySelector('.report-img-wrapper');
                    const img = activeReportSlot.querySelector('.report-img');
                    
                    img.onload = function() {
                        const aspect = img.naturalWidth / img.naturalHeight;
                        wrapper.dataset.aspect = aspect;
                        const slotWidth = activeReportSlot.clientWidth;
                        const slotHeight = activeReportSlot.clientHeight - 25;
                        let w = slotWidth, h = w / aspect;
                        if (h > slotHeight) { h = slotHeight; w = h * aspect; }
                        wrapper.style.width = w + 'px';
                        wrapper.style.height = h + 'px';
                        wrapper.style.top = ((slotHeight - h) / 2) + 'px';
                        wrapper.style.left = ((slotWidth - w) / 2) + 'px';
                        saveState();
                    };

                    img.src = e.target.result;
                    wrapper.style.display = 'block';
                    activeReportSlot.classList.add('has-image');
                    const hint = activeReportSlot.querySelector('.upload-hint');
                    if (hint) hint.style.display = 'none';
                }
                reader.readAsDataURL(file);
            }
            event.target.value = ''; 
        }

        function deleteDynamicImage(event, btn) {
            event.stopPropagation();
            const slot = btn.closest('.report-slot');
            const wrapper = slot.querySelector('.report-img-wrapper');
            const img = slot.querySelector('.report-img');
            img.src = '';
            wrapper.style.display = 'none';
            slot.classList.remove('has-image');
            const hint = slot.querySelector('.upload-hint');
            if (hint) hint.style.display = 'block';
            saveState();
        }

        function deleteFrame(event, btn) {
            event.stopPropagation();
            showModal("Delete Photo Frame", "Are you sure you want to delete this photo frame? Any image inside will be lost.", "Remove Frame", () => {
                const grid = btn.closest('.report-grid');
                btn.closest('.report-slot').remove();
                const addBtn = grid.querySelector('.add-slot-btn');
                if (addBtn) addBtn.style.display = ''; 
                saveState();
            });
        }

        function addSlot(btn) {
            const grid = btn.parentElement;
            const currentSlots = grid.querySelectorAll('.report-slot').length;
            if (currentSlots >= 4) {
                showToast("Maximum of 4 frames per page allowed.");
                btn.style.display = 'none';
                return;
            }

            const slotHtml = `
                <div class="report-slot image-container" onclick="triggerDynamicUpload(event, this)">
                    <span class="upload-hint">Click or Paste Photo</span>
                    <div class="report-img-wrapper">
                        <div class="resize-handle nw" data-corner="nw"></div>
                        <div class="resize-handle ne" data-corner="ne"></div>
                        <div class="resize-handle sw" data-corner="sw"></div>
                        <div class="resize-handle se" data-corner="se"></div>
                        <img class="report-img" alt="Photo">
                    </div>
                    <div class="delete-btn" onclick="deleteDynamicImage(event, this)" title="Remove Photo">Remove</div>
                    <div class="delete-frame-btn" onclick="deleteFrame(event, this)" title="Delete Frame">Remove Frame</div>
                    <div class="report-caption-box">
                        <span contenteditable="true" onclick="event.stopPropagation()">ENTER CAPTION</span>
                    </div>
                </div>
            `;
            const tempDiv = document.createElement('div');
            tempDiv.innerHTML = slotHtml.trim();
            grid.insertBefore(tempDiv.firstChild, btn);
            if (currentSlots + 1 >= 4) btn.style.display = 'none';
            saveState();
        }

        function addReportPage() {
            const wrapper = document.getElementById('report-pages-wrapper');
            const firstPage = document.querySelector('.report-page');
            const newPage = firstPage.cloneNode(true); 
            const newId = 'report-page-' + Date.now();
            newPage.id = newId;
            newPage.classList.remove('signoff-page'); 
            
            const delBtn = newPage.querySelector('.delete-page-btn');
            if (delBtn) {
                delBtn.setAttribute('onclick', `deleteReportPage('${newId}')`);
            }

            const grid = newPage.querySelector('.report-grid');
            if (!grid) {
                const newGrid = document.createElement('div');
                newGrid.className = 'report-grid';
                newPage.querySelector('.report-divider').after(newGrid);
            }
            const cleanGrid = newPage.querySelector('.report-grid');
            cleanGrid.style.display = 'grid';
            cleanGrid.innerHTML = ''; 
            
            const blankSlot = `
                <div class="report-slot image-container" onclick="triggerDynamicUpload(event, this)">
                    <span class="upload-hint">Click or Paste Photo</span>
                    <div class="report-img-wrapper">
                        <div class="resize-handle nw" data-corner="nw"></div>
                        <div class="resize-handle ne" data-corner="ne"></div>
                        <div class="resize-handle sw" data-corner="sw"></div>
                        <div class="resize-handle se" data-corner="se"></div>
                        <img class="report-img" alt="Photo">
                    </div>
                    <div class="delete-btn" onclick="deleteDynamicImage(event, this)" title="Remove Photo">Remove</div>
                    <div class="delete-frame-btn" onclick="deleteFrame(event, this)" title="Delete Frame">Remove Frame</div>
                    <div class="report-caption-box">
                        <span contenteditable="true" onclick="event.stopPropagation()">ENTER CAPTION</span>
                    </div>
                </div>
            `;
            cleanGrid.innerHTML += blankSlot + blankSlot + blankSlot + blankSlot;
            cleanGrid.innerHTML += `<div class="add-slot-btn" onclick="addSlot(this)" style="display: none;">Add Photo Frame</div>`;
            
            const signoffSt = newPage.querySelector('.signoff-statement'); if(signoffSt) signoffSt.remove();
            const signoffRem = newPage.querySelector('.signoff-remarks-container'); if(signoffRem) signoffRem.remove();
            const signoffG = newPage.querySelector('.signoff-grid'); if(signoffG) signoffG.remove();
            newPage.querySelectorAll('.report-sig-wrapper').forEach(el => el.remove());

            const actionContainer = document.getElementById('report-actions-container');
            wrapper.insertBefore(newPage, actionContainer);
            updatePageDeleteButtons();
            saveState();
        }

        function addSignoffPage() {
            const wrapper = document.getElementById('report-pages-wrapper');
            const firstPage = document.querySelector('.report-page');
            const newPage = firstPage.cloneNode(true); 
            const newId = 'report-page-' + Date.now();
            newPage.id = newId;
            newPage.classList.add('signoff-page');
            
            const delBtn = newPage.querySelector('.delete-page-btn');
            if (delBtn) {
                delBtn.setAttribute('onclick', `deleteReportPage('${newId}')`);
            }

            const grid = newPage.querySelector('.report-grid');
            if (grid) grid.remove();

            const divider = newPage.querySelector('.report-divider');
            if (divider) divider.remove();

            const signoffSt = newPage.querySelector('.signoff-statement'); if(signoffSt) signoffSt.remove();
            const signoffRem = newPage.querySelector('.signoff-remarks-container'); if(signoffRem) signoffRem.remove();
            const signoffG = newPage.querySelector('.signoff-grid'); if(signoffG) signoffG.remove();

            const signoffContentHtml = `
                <div class="signoff-statement" contenteditable="true">
                    We, the undersigned, hereby certify that the site installation, inspection, and technical verification works detailed in this field documentation report have been inspected, reviewed, and approved in accordance with specified engineering specifications and industry design standards.
                </div>
                
                <div class="signoff-remarks-container">
                    <div class="signoff-remarks-title">Remarks / Field Inspector Observations:</div>
                    <div class="signoff-remarks-box" contenteditable="true">
                        Enter site observations, recommended modifications, or commissioning remarks here...
                    </div>
                    <button class="delete-remarks-btn" onclick="deleteRemarks(this)">Remove Remarks</button>
                </div>
                
                <div class="signoff-grid">
                    <div class="signoff-card">
                        <button class="delete-signatory-btn" onclick="deleteSignatory(this)">Remove Signatory</button>
                        <div class="signoff-card-title">PREPARED BY:</div>
                        <div class="signoff-sig-zone" tabindex="0" onclick="triggerSignoffSigUpload(this)">
                            <span class="signoff-sig-placeholder">Click/Paste Signature</span>
                        </div>
                        <div class="signoff-info-line">NAME: <strong contenteditable="true">DENNE JOSHUA SUELAN</strong></div>
                        <div class="signoff-info-line">TITLE: <span contenteditable="true">Field Support Engineer</span></div>
                        <div class="signoff-info-line">DATE: <span contenteditable="true">JUNE 15, 2026</span></div>
                    </div>

                    <div class="signoff-card">
                        <button class="delete-signatory-btn" onclick="deleteSignatory(this)">Remove Signatory</button>
                        <div class="signoff-card-title">CHECKED BY:</div>
                        <div class="signoff-sig-zone" tabindex="0" onclick="triggerSignoffSigUpload(this)">
                            <span class="signoff-sig-placeholder">Click/Paste Signature</span>
                        </div>
                        <div class="signoff-info-line">NAME: <strong contenteditable="true">CESAR P. MANRESA</strong></div>
                        <div class="signoff-info-line">TITLE: <span contenteditable="true">Project Manager / PECE</span></div>
                        <div class="signoff-info-line">DATE: <span contenteditable="true">JUNE 15, 2026</span></div>
                    </div>

                    <div class="signoff-card">
                        <button class="delete-signatory-btn" onclick="deleteSignatory(this)">Remove Signatory</button>
                        <div class="signoff-card-title">APPROVED BY:</div>
                        <div class="signoff-sig-zone" tabindex="0" onclick="triggerSignoffSigUpload(this)">
                            <span class="signoff-sig-placeholder">Click/Paste Signature</span>
                        </div>
                        <div class="signoff-info-line">NAME: <strong contenteditable="true">CLIENT REPRESENTATIVE</strong></div>
                        <div class="signoff-info-line">TITLE: <span contenteditable="true">Operations Supervisor</span></div>
                        <div class="signoff-info-line">DATE: <span contenteditable="true">JUNE 15, 2026</span></div>
                    </div>
                </div>
            `;
            
            const contentDiv = document.createElement('div');
            contentDiv.innerHTML = signoffContentHtml.trim();
            while (contentDiv.firstChild) {
                newPage.appendChild(contentDiv.firstChild);
            }
            newPage.querySelectorAll('.report-sig-wrapper').forEach(el => el.remove());

            const actionContainer = document.getElementById('report-actions-container');
            wrapper.insertBefore(newPage, actionContainer);
            updatePageDeleteButtons();
            saveState();
        }

        function deleteRemarks(btn) {
            showModal("Delete Remarks Area", "Are you sure you want to remove the remarks section from this sign-off page?", "Remove Remarks", () => {
                btn.closest('.signoff-remarks-container').remove();
                saveState();
            });
        }
        
        function deleteSignatory(btn) {
            showModal("Delete Signatory Card", "Are you sure you want to remove this signatory card?", "Remove Signatory", () => {
                const card = btn.closest('.signoff-card');
                const grid = card.closest('.signoff-grid');
                card.remove();
                
                const remainingCards = grid.querySelectorAll('.signoff-card').length;
                if (remainingCards > 0) {
                    grid.style.gridTemplateColumns = `repeat(${remainingCards}, 1fr)`;
                } else {
                    grid.style.display = 'none';
                }
                saveState();
            });
        }

        function triggerSignoffSigUpload(box) {
            activeSignoffSigBox = box;
            document.getElementById('signoff-sig-upload').click();
        }

        function handleSignoffSigUpload(event) {
            const file = event.target.files[0];
            if (file && activeSignoffSigBox) {
                const reader = new FileReader();
                reader.onload = function(e) {
                    applySignoffSignature(e.target.result, activeSignoffSigBox);
                };
                reader.readAsDataURL(file);
            }
            event.target.value = '';
        }

        function applySignoffSignature(dataUrl, sigBox) {
            if (!sigBox.id) {
                sigBox.id = 'sig-zone-' + Date.now() + Math.floor(Math.random() * 1000);
            }

            const placeholder = sigBox.querySelector('.signoff-sig-placeholder');
            if (placeholder) placeholder.style.opacity = '0';

            const page = sigBox.closest('.report-page');
            const pageRect = page.getBoundingClientRect();
            const boxRect = sigBox.getBoundingClientRect();
            
            const wrapperEl = document.getElementById('report-pages-wrapper');
            let scale = 1;
            if (wrapperEl && wrapperEl.style.transform) {
                const match = wrapperEl.style.transform.match(/scale\(([^)]+)\)/);
                if (match) scale = parseFloat(match[1]);
            }

            const top = (boxRect.top - pageRect.top) / scale - 30; 
            const left = (boxRect.left - pageRect.left) / scale + 10;
            
            const sigWrapperHtml = `
                <div class="report-sig-wrapper image-container has-image" data-source-id="${sigBox.id}" style="position: absolute; left: ${left}px; top: ${top}px; width: 140px; height: 60px; z-index: 1000;">
                    <div class="resize-handle nw" data-corner="nw"></div>
                    <div class="resize-handle ne" data-corner="ne"></div>
                    <div class="resize-handle sw" data-corner="sw"></div>
                    <div class="resize-handle se" data-corner="se"></div>
                    <img class="report-sig-img" src="${dataUrl}" style="width: 100%; height: 100%; object-fit: contain; pointer-events: none;">
                    <div class="delete-btn" onclick="removeReportSig(event, this)" title="Remove Signature">Remove</div>
                </div>
            `;

            const tempDiv = document.createElement('div');
            tempDiv.innerHTML = sigWrapperHtml.trim();
            const spawnedWrapper = tempDiv.firstChild;
            
            page.appendChild(spawnedWrapper);
            saveState();
        }

        function removeReportSig(event, btn) {
            event.stopPropagation();
            const wrapper = btn.closest('.report-sig-wrapper');
            const sourceId = wrapper.dataset.sourceId;
            if (sourceId) {
                const sourceZone = document.getElementById(sourceId);
                if (sourceZone) {
                    const placeholder = sourceZone.querySelector('.signoff-sig-placeholder');
                    if (placeholder) placeholder.style.opacity = '1';
                }
            }
            wrapper.remove();
            saveState();
        }

        function spawnDiagramImage(dataUrl, customStyle = null) {
            let frame = getVisibleDrawingFrame();
            
            const wrapper = document.createElement('div');
            wrapper.className = 'diagram-wrapper image-container has-image';
            wrapper.style.display = 'block'; 
            
            const corners = ['nw', 'ne', 'sw', 'se'];
            corners.forEach(c => {
                const handle = document.createElement('div');
                handle.className = `resize-handle ${c}`;
                handle.dataset.corner = c;
                wrapper.appendChild(handle);
            });
            
            const img = document.createElement('img');
            img.className = 'diagram-img';
            img.alt = 'Diagram';
            
            const deleteBtn = document.createElement('div');
            deleteBtn.className = 'delete-btn';
            deleteBtn.innerText = 'Remove';
            deleteBtn.title = 'Remove Diagram';
            deleteBtn.onclick = function(e) {
                e.stopPropagation();
                wrapper.remove();
                checkDiagramHint();
                saveState();
            };
            
            wrapper.appendChild(img);
            wrapper.appendChild(deleteBtn);
            frame.appendChild(wrapper);
            
            img.onload = function() {
                const aspect = this.naturalWidth / this.naturalHeight;
                wrapper.dataset.aspect = aspect;
                if (customStyle) {
                    wrapper.style.width = customStyle.width || '300px';
                    wrapper.style.height = customStyle.height || (300 / aspect) + 'px';
                    wrapper.style.top = customStyle.top || '100px';
                    wrapper.style.left = customStyle.left || '400px';
                    if (customStyle.zIndex) wrapper.style.zIndex = customStyle.zIndex;
                } else {
                    wrapper.style.width = '300px';
                    wrapper.style.height = (300 / aspect) + 'px';
                    const offset = document.querySelectorAll('.diagram-wrapper').length * 20;
                    wrapper.style.top = (100 + offset) + 'px';
                    wrapper.style.left = (400 + offset) + 'px';
                }
                const hint = frame.querySelector('.diagram-hint');
                if(hint) hint.style.display = 'none';
                saveState();
            };
            img.src = dataUrl;
        }

        function checkDiagramHint() {
            document.querySelectorAll('.drawing-frame').forEach(frame => {
                const hasAssets = frame.querySelectorAll('.diagram-wrapper, .network-node').length > 0;
                const hint = frame.querySelector('.diagram-hint');
                if (hint) hint.style.display = hasAssets ? 'none' : 'block';
            });
        }

        function applyImageToElement(dataUrl, imgId) {
            const imgElement = document.getElementById(imgId);
            if(!imgElement) return;
            imgElement.src = dataUrl;
            imgElement.style.display = 'block';
            
            const hintElement = document.getElementById(imgId.replace('img', 'hint'));
            if (hintElement) hintElement.style.display = 'none';
            
            if(imgId.includes('signature-img')) {
                const wrapperId = imgId.replace('img', 'wrapper');
                const sigWrapper = document.getElementById(wrapperId);
                const sigCellId = imgId.replace('img', 'cell').replace('signature-', 'sig-');
                const sigCell = document.getElementById(sigCellId) || document.querySelector('.signature-cell');
                
                if (sigWrapper) {
                    sigWrapper.classList.add('has-image'); 
                    if(sigCell) sigCell.classList.add('has-image');
                    sigWrapper.style.display = 'block';
                    
                    if (!sigWrapper.dataset.positioned) {
                        const page = sigWrapper.closest('.drawing-page');
                        if (page && sigCell) {
                            const containerRect = page.getBoundingClientRect();
                            const cellRect = sigCell.getBoundingClientRect();
                            sigWrapper.style.top = (cellRect.top - containerRect.top + 10) + 'px';
                            sigWrapper.style.left = (cellRect.left - containerRect.left + 60) + 'px';
                            sigWrapper.dataset.positioned = "true";
                        }
                    }
                }
            } else if(imgId.includes('logo-img') || imgId.includes('report-logo-img')) {
                const containerId = imgId.replace('img', 'container');
                const container = document.getElementById(containerId);
                if(container) container.classList.add('has-image');
            }
            saveState();
        }

        function handleImageUpload(event, baseId) {
            if (baseId === 'diagram-img') {
                const files = event.target.files;
                for (let i = 0; i < files.length; i++) {
                    const reader = new FileReader();
                    reader.onload = function(e) { spawnDiagramImage(e.target.result); };
                    reader.readAsDataURL(files[i]);
                }
            } else {
                const file = event.target.files[0];
                if (file) {
                    const reader = new FileReader();
                    reader.onload = function(e) { 
                        let targetId = baseId;
                        if (baseId !== 'report-logo-img') {
                             targetId = baseId + '-1'; 
                        }
                        applyImageToElement(e.target.result, targetId); 
                    }
                    reader.readAsDataURL(file);
                }
            }
            event.target.value = ''; 
        }

        function toggleLeftBlock(forceState = null) {
            document.querySelectorAll('.left-block').forEach(block => {
                if (forceState === false) {
                    block.style.display = 'none';
                } else if (forceState === true) {
                    block.style.display = 'block';
                } else {
                    block.style.display = block.style.display === 'none' ? 'block' : 'none';
                }
            });
            saveState();
        }

        function updateField(elementId, textValue) {
            if(elementId.startsWith('field-') || elementId.startsWith('bfield-') || elementId === 'doc-main-title') {
                const el = document.getElementById(elementId);
                if (el) { el.innerText = textValue; adjustFontSize(el); }
                
                document.querySelectorAll(`[id^="${elementId}-"]`).forEach(clone => {
                    clone.innerText = textValue;
                    adjustFontSize(clone);
                });
            }
        }

        function clearAllData() {
            showModal(
                "Confirm Reset Layout",
                "Are you sure you want to reset all images and custom text values back to default configurations?",
                "Reset Workspace",
                () => {
                    if (currentMode === 'drawing') {
                        document.querySelectorAll('.diagram-wrapper, .network-node, .connection-canvas path').forEach(el => el.remove());
                        checkDiagramHint();
                        document.querySelectorAll('.signature-img').forEach(img => {
                             if(img.id) deleteImage(null, img.id, img.id.replace('img', 'hint'), img.id.replace('img', 'wrapper'));
                        });
                        document.querySelectorAll('.logo-img').forEach(img => {
                             if(img.id) deleteImage(null, img.id, img.id.replace('img', 'hint'), img.id.replace('img', 'container'));
                        });
                        
                        document.querySelectorAll('.drawing-page').forEach((page, idx) => {
                            if (idx > 0) page.remove();
                        });
                        
                        toggleLeftBlock(true);
                        loadPreset('structured');
                    } else {
                        deleteImage(null, 'report-logo-img', 'report-logo-hint', 'report-logo-container');
                        document.querySelectorAll('.report-page').forEach((page, idx) => {
                            if (idx > 0) page.remove();
                        });
                        document.querySelectorAll('.report-slot').forEach(slot => {
                            const btn = slot.querySelector('.delete-btn');
                            if (btn) deleteDynamicImage(new MouseEvent('click'), btn);
                        });
                    }
                    updatePageDeleteButtons();
                    saveState();
                    showToast("Workspace was fully reset successfully.");
                }
            );
        }

        function exportProjectJSON() {
            const projectState = {
                drawing: document.getElementById('drawing-pages-wrapper').innerHTML,
                report: document.getElementById('report-pages-wrapper').innerHTML,
                paper: document.getElementById('paper-size-select').value,
                maxZ: maxZIndex
            };

            const dataStr = "data:text/json;charset=utf-8," + encodeURIComponent(JSON.stringify(projectState));
            const downloadAnchor = document.createElement('a');
            downloadAnchor.setAttribute("href", dataStr);
            downloadAnchor.setAttribute("download", "TwaTemplato_project.edproj");
            document.body.appendChild(downloadAnchor);
            downloadAnchor.click();
            downloadAnchor.remove();
        }

        function importProjectJSON(event) {
            const file = event.target.files[0];
            if (!file) return;

            const reader = new FileReader();
            reader.onload = function(e) {
                try {
                    const parsed = JSON.parse(e.target.result);
                    if (parsed.drawing && parsed.report) {
                        isRestoring = true;
                        document.getElementById('drawing-pages-wrapper').innerHTML = parsed.drawing;
                        document.getElementById('report-pages-wrapper').innerHTML = parsed.report;
                        document.getElementById('paper-size-select').value = parsed.paper || 'a4';
                        maxZIndex = parsed.maxZ || 10;
                        
                        changePaperSize(true);
                        attachResizeObserver();
                        updatePageDeleteButtons();
                        
                        document.querySelectorAll('.connection-canvas path').forEach(path => {
                            path.onclick = function(e) {
                                if (!isLinkMode) {
                                    activeLinkPath = this;
                                    document.getElementById('link-config-modal').style.display = 'flex';
                                }
                            };
                        });
                        
                        stateHistory = [];
                        historyIndex = -1;
                        saveState();
                        
                        isRestoring = false;
                        showToast("Successfully loaded .edproj project layout.");
                    } else {
                        showToast("Invalid project file format.");
                    }
                } catch(err) {
                    showToast("Error processing project layout parameters.");
                }
            };
            reader.readAsText(file);
            event.target.value = ''; 
        }

        function exportToPDF() {
            const isDrawing = currentMode === 'drawing';
            const wrapperId = isDrawing ? 'drawing-pages-wrapper' : 'report-pages-wrapper';
            const element = document.getElementById(wrapperId);
            
            const oldTransform = element.style.transform;
            element.style.transform = 'none';
            element.classList.add('exporting');

            let opt;
            if (isDrawing) {
                const paperSize = document.getElementById('paper-size-select').value;
                opt = {
                    margin:       0,
                    filename:     `TwaTemplato-drawing-${paperSize}.pdf`,
                    image:        { type: 'jpeg', quality: 0.98 },
                    html2canvas:  { scale: 2, useCORS: true },
                    jsPDF:        { unit: 'px', format: getPaperDimensions(paperSize), orientation: 'landscape' },
                    pagebreak:    { mode: ['css', 'legacy'] }
                };
            } else {
                opt = {
                    margin:       0,
                    filename:     `TwaTemplato-report.pdf`,
                    image:        { type: 'jpeg', quality: 0.98 },
                    html2canvas:  { scale: 2, useCORS: true },
                    jsPDF:        { unit: 'px', format: [793, 1122], orientation: 'portrait' },
                    pagebreak:    { mode: ['css', 'legacy'] }
                };
            }

            html2pdf().set(opt).from(element).save().then(() => {
                element.classList.remove('exporting');
                element.style.transform = oldTransform; 
            }).catch(error => {
                console.error("PDF Export Error:", error);
                element.classList.remove('exporting');
                element.style.transform = oldTransform; 
                showToast("Failed to export PDF. Please try again.");
            });
        }

        document.addEventListener('keydown', function(event) {
            const isInputActive = document.activeElement.tagName === 'INPUT' || document.activeElement.closest('[contenteditable="true"]');
            
            const cmdOrCtrl = event.ctrlKey || event.metaKey;
            const shift = event.shiftKey;
            const key = event.key.toLowerCase();

            if (cmdOrCtrl) {
                if (key === 'a') {
                    if (!isInputActive) {
                        event.preventDefault();
                        const frame = getVisibleDrawingFrame();
                        if (frame) {
                            frame.querySelectorAll('.network-node').forEach(n => n.classList.add('selected'));
                        }
                    }
                } else if (key === 'z') {
                    if (!isInputActive) {
                        event.preventDefault();
                        if (shift) redo(); 
                        else undo(); 
                    } 
                } else if (key === 'y') {
                    if (!isInputActive) {
                        event.preventDefault();
                        redo(); 
                    }
                } else if (key === 's') {
                    event.preventDefault(); exportProjectJSON();
                } else if (key === 'o') {
                    event.preventDefault(); document.getElementById('project-loader-input').click();
                } else if (key === 'r') {
                    event.preventDefault(); clearAllData();
                } else if (key === 'p') {
                    event.preventDefault(); exportToPDF();
                } else if (key === '=' || key === '+') {
                    event.preventDefault(); zoom(0.1);
                } else if (key === '-') {
                    event.preventDefault(); zoom(-0.1);
                } else if (key === '0') {
                    event.preventDefault(); resetZoom();
                }
            } else if (key === 'g' && !isInputActive) {
                event.preventDefault();
                toggleGrid();
            }
        });

        document.addEventListener('paste', function(event) {
            const items = (event.clipboardData || event.originalEvent.clipboardData).items;
            let blob = null;
            for (let index in items) {
                if (items[index].kind === 'file' && items[index].type.startsWith('image/')) {
                    blob = items[index].getAsFile();
                    break;
                }
            }

            if (!blob) return;

            if (currentMode === 'drawing') {
                let targetImgId = null;
                if (event.target.closest('.signature-cell')) {
                    const sigWrapper = event.target.closest('.signature-cell').parentNode.closest('table').parentNode.parentNode.querySelector('.signature-img');
                    if (sigWrapper) targetImgId = sigWrapper.id;
                }
                else if (event.target.closest('.logo-section')) {
                     const logoImg = event.target.closest('.logo-section').querySelector('.logo-img');
                     if(logoImg) targetImgId = logoImg.id;
                }
                else if (event.target.closest('.diagram-area')) targetImgId = 'diagram-img';
                
                if (!targetImgId && !event.target.closest('[contenteditable="true"]')) targetImgId = 'diagram-img';

                if (targetImgId) {
                    event.preventDefault(); 
                    const reader = new FileReader();
                    reader.onload = function(e) {
                        if (targetImgId === 'diagram-img') spawnDiagramImage(e.target.result);
                        else applyImageToElement(e.target.result, targetImgId);
                    };
                    reader.readAsDataURL(blob);
                }
            } 
            else if (currentMode === 'report') {
                const slot = event.target.closest('.report-slot');
                if (slot && !event.target.hasAttribute('contenteditable') && !slot.classList.contains('has-image')) {
                    event.preventDefault();
                    const reader = new FileReader();
                    reader.onload = function(e) {
                        const wrapper = slot.querySelector('.report-img-wrapper');
                        const img = slot.querySelector('.report-img');
                        img.onload = function() {
                            const aspect = img.naturalWidth / img.naturalHeight;
                            wrapper.dataset.aspect = aspect;
                            const slotWidth = slot.clientWidth;
                            const slotHeight = slot.clientHeight - 25;
                            let w = slotWidth, h = w / aspect;
                            if (h > slotHeight) { h = slotHeight; w = h * aspect; }
                            wrapper.style.width = w + 'px';
                            wrapper.style.height = h + 'px';
                            wrapper.style.top = ((slotHeight - h) / 2) + 'px';
                            wrapper.style.left = ((slotWidth - w) / 2) + 'px';
                            saveState();
                        };
                        img.src = e.target.result;
                        wrapper.style.display = 'block';
                        slot.classList.add('has-image');
                        const hint = slot.querySelector('.upload-hint');
                        if (hint) hint.style.display = 'none';
                    }
                    reader.readAsDataURL(blob);
                } else if (event.target.closest('#report-logo-container')) {
                    event.preventDefault();
                    const reader = new FileReader();
                    reader.onload = function(e) { applyImageToElement(e.target.result, 'report-logo-img'); };
                    reader.readAsDataURL(blob);
                } else {
                    const sigZone = event.target.closest('.signoff-sig-zone');
                    if (sigZone) {
                        event.preventDefault();
                        const reader = new FileReader();
                        reader.onload = function(e) { applySignoffSignature(e.target.result, sigZone); };
                        reader.readAsDataURL(blob);
                    }
                }
            }
        });

        function deleteImage(event, imgId, hintId, containerId) {
            if (event && typeof event.stopPropagation === 'function') event.stopPropagation(); 
            const imgElement = document.getElementById(imgId);
            if(imgElement) { imgElement.src = ''; imgElement.style.display = 'none'; }
            
            const hintElement = document.getElementById(hintId);
            if (hintElement) hintElement.style.display = ''; 
            
            const container = document.getElementById(containerId);
            if (container) {
                container.style.display = container.classList.contains('signature-wrapper') ? 'none' : 'flex';
                container.classList.remove('has-image');
            }
            
            if (imgId.includes('signature-img')) {
                const cellId = imgId.replace('img', 'cell').replace('signature-', 'sig-');
                const cell = document.getElementById(cellId);
                if (cell) cell.classList.remove('has-image');
            }
            saveState();
        }

        function adjustFontSize(el) {
            const parent = el.closest('td, .bottom-table > div, .report-caption-box, .report-titles, .node-label');
            if (!parent) return;

            let currentFs = parseFloat(el.dataset.baseFontSize);
            if (isNaN(currentFs)) currentFs = 12;
            if (el.classList.contains('text-only')) currentFs = 14;
            el.style.fontSize = currentFs + 'px'; 
            
            while ((parent.scrollHeight > parent.clientHeight + 2 || parent.scrollWidth > parent.clientWidth + 2) && currentFs > 5) {
                currentFs -= 0.5;
                el.style.fontSize = currentFs + 'px';
            }
        }

        function attachResizeObserver() {
            if (leftBlockObserver) leftBlockObserver.disconnect();
            document.querySelectorAll('.left-block').forEach(block => {
                leftBlockObserver = new ResizeObserver(() => {
                    if(isRestoring) return;
                    block.querySelectorAll('[contenteditable="true"]').forEach(el => adjustFontSize(el));
                });
                leftBlockObserver.observe(block);
            });
        }

        function toggleGrid() { document.querySelectorAll('.diagram-area').forEach(a => a.classList.toggle('grid-overlay')); }

        function setCanvasTheme(themeName) {
            document.querySelectorAll('.diagram-area').forEach(diagArea => {
                diagArea.classList.remove('theme-dark', 'theme-blueprint');
                if (themeName !== 'light') diagArea.classList.add('theme-' + themeName);
            });
        }

        function resetFloaters() {
            document.querySelectorAll('.drawing-page').forEach(page => {
                const sigWrapper = page.querySelector('.signature-wrapper');
                page.querySelectorAll('.diagram-wrapper').forEach((wrapper, index) => {
                    wrapper.style.top = (50 + (index * 20)) + 'px';
                    wrapper.style.left = (380 + (index * 20)) + 'px';
                    wrapper.style.width = '300px';
                    const aspect = parseFloat(wrapper.dataset.aspect) || 1.4;
                    wrapper.style.height = (300 / aspect) + 'px';
                });

                if (sigWrapper && sigWrapper.style.display === 'block') {
                    const sigCell = page.querySelector('.signature-cell');
                    if (sigCell) {
                        const containerRect = page.getBoundingClientRect();
                        const cellRect = sigCell.getBoundingClientRect();
                        sigWrapper.style.top = (cellRect.top - containerRect.top + 10) + 'px';
                        sigWrapper.style.left = (cellRect.left - containerRect.left + 60) + 'px';
                    }
                }
            });
            saveState();
        }

        function loadPreset(presetType) {
            const company = "REVLV SOLUTIONS INC.";
            const drawn = "DENNE JOSHUA SUELAN";
            const checked = "CESAR P. MANRESA";
            const valid = "12-22-2027";
            const reg = "0005060";
            
            toggleNetworkPalette(false);

            if (presetType === 'structured') {
                updateField('doc-main-title', 'STRUCTURED CABLING');
                updateField('field-company', company);
                updateField('field-project', 'INSTALLATION OF LOW EARTH ORBIT SATELLITE TO ONE AYALA TOWER, ING PHILIPPINES');
                updateField('field-client', 'ING PHILIPPINES');
                updateField('field-location', 'ONE AYALA TOWER, MAKATI CITY');
                updateField('field-cert-label', 'FOR ECE CERTIFICATION:');
                updateField('field-pece', checked);
                updateField('field-reg', reg);
                updateField('field-valid', valid);
                updateField('bfield-company', company);
                updateField('bfield-subject', 'STRUCTURED CABLING');
                updateField('bfield-author', drawn);
                updateField('bfield-engineer', drawn);
                updateField('bfield-scale', 'NTS');
                updateField('bfield-revision', '00');
                updateField('bfield-project', 'INSTALLATION OF LOW EARTH ORBIT SATELLITE TO WORLD PLAZA, ING PHILIPPINES');
                updateField('bfield-drawing', 'STRUCTURED CABLING ROUTING');
            }
            else if (presetType === 'cctv') {
                updateField('doc-main-title', 'IP CCTV SURVEILLANCE');
                updateField('field-company', company);
                updateField('field-project', 'IP CCTV INSTALLATION & SECURITY OVERHAUL, ING MAIN HEADQUARTERS');
                updateField('field-client', 'ING MAIN BRANCH');
                updateField('field-location', 'WORLD PLAZA, BONIFACIO GLOBAL CITY');
                updateField('field-cert-label', 'FOR SECURITY SYSTEMS CERTIFICATION:');
                updateField('field-pece', checked);
                updateField('field-reg', reg);
                updateField('field-valid', valid);
                updateField('bfield-company', company);
                updateField('bfield-subject', 'SURVEILLANCE / SECURITY');
                updateField('bfield-author', drawn);
                updateField('bfield-engineer', drawn);
                updateField('bfield-scale', '1:100');
                updateField('bfield-revision', '01');
                updateField('bfield-project', 'IP CCTV INSTALLATION & OVERHAUL, WORLD PLAZA, BGC');
                updateField('bfield-drawing', 'CAMERA LAYOUT & RISER');
            }
            else if (presetType === 'fdas') {
                updateField('doc-main-title', 'FIRE DETECTION & ALARM');
                updateField('field-company', company);
                updateField('field-project', 'FIRE DETECTION SYSTEM AND ADDRESSABLE DETECTOR UPGRADE');
                updateField('field-client', 'ONE AYALA TOWER CORP');
                updateField('field-location', 'ONE AYALA, MAKATI CITY');
                updateField('field-cert-label', 'FOR PEE / ME CERTIFICATION:');
                updateField('field-pece', 'ENG. REYNOLD G. SANTIAGO');
                updateField('field-reg', '0009874');
                updateField('field-valid', '05-18-2028');
                updateField('bfield-company', company);
                updateField('bfield-subject', 'FDAS SAFETY DRAWINGS');
                updateField('bfield-author', drawn);
                updateField('bfield-engineer', 'ENG. REYNOLD G. SANTIAGO');
                updateField('bfield-scale', '1:200');
                updateField('bfield-revision', '00');
                updateField('bfield-project', 'FIRE ALARM DESIGN - TOWER 1 LAYOUT');
                updateField('bfield-drawing', 'FDAS SCHEMATIC SCHEDULING');
            }
            else if (presetType === 'acs') {
                updateField('doc-main-title', 'ACCESS CONTROL SYSTEM');
                updateField('field-company', company);
                updateField('field-project', 'BIOMETRIC SECURITY DEPLOYMENT, ING MAIN HEADQUARTERS');
                updateField('field-client', 'ING MAIN BRANCH');
                updateField('field-location', 'WORLD PLAZA, BONIFACIO GLOBAL CITY');
                updateField('field-cert-label', 'FOR SECURITY SYSTEMS CERTIFICATION:');
                updateField('field-pece', checked);
                updateField('field-reg', reg);
                updateField('field-valid', valid);
                updateField('bfield-company', company);
                updateField('bfield-subject', 'ELECTRONIC SECURITY');
                updateField('bfield-author', drawn);
                updateField('bfield-engineer', drawn);
                updateField('bfield-scale', '1:100');
                updateField('bfield-revision', '00');
                updateField('bfield-project', 'BIOMETRIC SECURITY DEPLOYMENT');
                updateField('bfield-drawing', 'ACS DOOR LAYOUT');
            }
            else if (presetType === 'pa') {
                updateField('doc-main-title', 'PUBLIC ADDRESS SYSTEM');
                updateField('field-company', company);
                updateField('field-project', 'BACKGROUND MUSIC & PAGING SYSTEM INSTALLATION');
                updateField('field-client', 'ING PHILIPPINES');
                updateField('field-location', 'ONE AYALA TOWER, MAKATI CITY');
                updateField('field-cert-label', 'FOR ECE CERTIFICATION:');
                updateField('field-pece', checked);
                updateField('field-reg', reg);
                updateField('field-valid', valid);
                updateField('bfield-company', company);
                updateField('bfield-subject', 'AUDIO / VISUAL DRAWINGS');
                updateField('bfield-author', drawn);
                updateField('bfield-engineer', drawn);
                updateField('bfield-scale', 'NTS');
                updateField('bfield-revision', '00');
                updateField('bfield-project', 'BACKGROUND MUSIC & PAGING SYSTEM');
                updateField('bfield-drawing', 'SPEAKER ZONING DIAGRAM');
            }
            else if (presetType === 'electrical') {
                updateField('doc-main-title', 'ELECTRICAL POWER DISTRIBUTION');
                updateField('field-company', company);
                updateField('field-project', 'MAIN POWER UPGRADE AND RETROFITTING');
                updateField('field-client', 'ONE AYALA TOWER CORP');
                updateField('field-location', 'ONE AYALA, MAKATI CITY');
                updateField('field-cert-label', 'FOR PEE CERTIFICATION:');
                updateField('field-pece', 'ENG. ALBERT V. MENDOZA');
                updateField('field-reg', '0012345');
                updateField('field-valid', '08-12-2027');
                updateField('bfield-company', company);
                updateField('bfield-subject', 'ELECTRICAL LAYOUT');
                updateField('bfield-author', drawn);
                updateField('bfield-engineer', 'ENG. ALBERT V. MENDOZA');
                updateField('bfield-scale', '1:150');
                updateField('bfield-revision', '01');
                updateField('bfield-project', 'MAIN POWER UPGRADE - TOWER 1');
                updateField('bfield-drawing', 'POWER SINGLE LINE DIAGRAM');
            }
            else if (presetType === 'hvac') {
                updateField('doc-main-title', 'HVAC / MECHANICAL LAYOUT');
                updateField('field-company', company);
                updateField('field-project', 'AIR CONDITIONING SYSTEM UPGRADE');
                updateField('field-client', 'ING PHILIPPINES');
                updateField('field-location', 'ONE AYALA TOWER, MAKATI CITY');
                updateField('field-cert-label', 'FOR PME CERTIFICATION:');
                updateField('field-pece', 'ENG. ROBERTO L. SANTOS');
                updateField('field-reg', '0054321');
                updateField('field-valid', '11-30-2028');
                updateField('bfield-company', company);
                updateField('bfield-subject', 'MECHANICAL DRAWINGS');
                updateField('bfield-author', drawn);
                updateField('bfield-engineer', 'ENG. ROBERTO L. SANTOS');
                updateField('bfield-scale', '1:100');
                updateField('bfield-revision', '00');
                updateField('bfield-project', 'AC UPGRADE & RETROFITTING');
                updateField('bfield-drawing', 'HVAC DUCTING PLAN');
            }
            else if (presetType === 'plumbing') {
                updateField('doc-main-title', 'PLUMBING & SANITARY PLAN');
                updateField('field-company', company);
                updateField('field-project', 'WATER PIPING & DRAINAGE RETROFIT');
                updateField('field-client', 'ONE AYALA TOWER CORP');
                updateField('field-location', 'ONE AYALA, MAKATI CITY');
                updateField('field-cert-label', 'FOR SANITARY ENG. CERTIFICATION:');
                updateField('field-pece', 'ENG. MICHAEL T. REYES');
                updateField('field-reg', '0098765');
                updateField('field-valid', '02-15-2029');
                updateField('bfield-company', company);
                updateField('bfield-subject', 'PLUMBING LAYOUT');
                updateField('bfield-author', drawn);
                updateField('bfield-engineer', 'ENG. MICHAEL T. REYES');
                updateField('bfield-scale', '1:100');
                updateField('bfield-revision', '02');
                updateField('bfield-project', 'WATER PIPING & DRAINAGE RETROFIT');
                updateField('bfield-drawing', 'SANITARY RISER DIAGRAM');
            }
            else if (presetType === 'network') {
                updateField('doc-main-title', 'NETWORK INFRASTRUCTURE');
                updateField('field-company', company);
                updateField('field-project', 'CORE NETWORK DEPLOYMENT AND CABLING, ING MAIN HEADQUARTERS');
                updateField('field-client', 'ING MAIN BRANCH');
                updateField('field-location', 'WORLD PLAZA, BONIFACIO GLOBAL CITY');
                updateField('field-cert-label', 'FOR ECE CERTIFICATION:');
                updateField('field-pece', checked);
                updateField('field-reg', reg);
                updateField('field-valid', valid);
                updateField('bfield-company', company);
                updateField('bfield-subject', 'NETWORK LAYOUT');
                updateField('bfield-author', drawn);
                updateField('bfield-engineer', drawn);
                updateField('bfield-scale', 'NTS');
                updateField('bfield-revision', '00');
                updateField('bfield-project', 'CORE NETWORK DEPLOYMENT AND CABLING');
                updateField('bfield-drawing', 'NETWORK TOPOLOGY DIAGRAM');
                toggleNetworkPalette(true);
            }
            else if (presetType === 'network_cctv') {
                updateField('doc-main-title', 'NETWORK & CCTV SURVEILLANCE');
                updateField('field-company', company);
                updateField('field-project', 'IP SURVEILLANCE AND NETWORK INFRASTRUCTURE INTEGRATION');
                updateField('field-client', 'ING MAIN BRANCH');
                updateField('field-location', 'WORLD PLAZA, BONIFACIO GLOBAL CITY');
                updateField('field-cert-label', 'FOR ECE/SECURITY CERTIFICATION:');
                updateField('field-pece', checked);
                updateField('field-reg', reg);
                updateField('field-valid', valid);
                updateField('bfield-company', company);
                updateField('bfield-subject', 'NETWORK / SECURITY');
                updateField('bfield-author', drawn);
                updateField('bfield-engineer', drawn);
                updateField('bfield-scale', '1:100');
                updateField('bfield-revision', '00');
                updateField('bfield-project', 'IP SURVEILLANCE AND NETWORK INTEGRATION');
                updateField('bfield-drawing', 'SYSTEM ARCHITECTURE AND LAYOUT');
                toggleNetworkPalette(true);
            }
            saveState();
        }

        window.addEventListener('resize', fitToScreen);

        document.addEventListener('DOMContentLoaded', () => {
            document.querySelectorAll('[contenteditable="true"]').forEach(el => {
                const computed = window.getComputedStyle(el);
                el.dataset.baseFontSize = el.style.fontSize ? parseFloat(el.style.fontSize) : parseFloat(computed.fontSize);
                adjustFontSize(el);
            });
            attachResizeObserver();
            fitToScreen();
            updatePageDeleteButtons();
            
            // Set initial state
            saveState();
        });