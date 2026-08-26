/**
 * CIMS Frontend SPA Controller (app.js)
 * Coordinates UI state, navigation routing, forms validation, and API bindings.
 */

// Global App State
const state = {
    currentUser: null,
    activeView: 'dashboard',
    cart: {},
    categories: [],
    suppliers: [],
    products: [],
    purchaseOrders: [],
    currentPOFilter: 'All',
    activeStockFilter: 'all',
    activeCategoryFilter: 'all',
    salesFilter: {
        filterType: '',
        startDate: '',
        endDate: '',
        quickDate: 'custom',
        filterTxnId: '',
        filterStaffId: '',
        minAmount: '',
        maxAmount: ''
    }
};

// UI DOM References
const DOM = {
    app: document.getElementById('app'),
    loginOverlay: document.getElementById('login-overlay-container'),
    toastHolder: document.getElementById('toast-holder'),
    sidebarAvatar: document.getElementById('sidebar-avatar'),
    sidebarFullname: document.getElementById('sidebar-fullname'),
    sidebarRole: document.getElementById('sidebar-role'),
    navLinks: document.querySelectorAll('.nav-link'),
    logoutTrigger: document.getElementById('logout-trigger')
};

// Toast notification helper
function showToast(message, type = 'success') {
    const toast = document.createElement('div');
    toast.className = `toast toast-${type}`;
    
    let icon = 'ℹ️';
    if (type === 'success') icon = '✅';
    if (type === 'warning') icon = '⚠️';
    if (type === 'error') icon = '❌';

    toast.innerHTML = `<span>${icon}</span><div>${message}</div>`;
    DOM.toastHolder.appendChild(toast);
    
    // Auto remove toast after 4s
    setTimeout(() => {
        toast.style.animation = 'slideInRight 0.3s reverse';
        setTimeout(() => toast.remove(), 300);
    }, 4000);
}

function formatProductCode(id) {
    if (id && id.startsWith('INV') && !id.includes('-')) {
        return 'INV-' + id.substring(3);
    }
    return id;
}

function formatSupplierCode(id) {
    if (id && id.startsWith('SUP') && !id.includes('-')) {
        return 'SUP-' + id.substring(3);
    }
    return id;
}

function formatTransactionId(id) {
    const idStr = String(id);
    if (idStr.startsWith('TRX') && !idStr.includes('-')) {
        return 'TRX-' + idStr.substring(3);
    }
    if (idStr.startsWith('TRX-')) {
        return idStr;
    }
    return `TRX-${idStr.padStart(3, '0')}`;
}

// Router: Switch views (with client-side RBAC validation)
function showView(viewName) {
    // 1. RBAC authorization check before transitioning
    if (!state.currentUser) {
        showLoginScreen();
        return;
    }

    const role = state.currentUser.role;
    
    // Access lists
    const staffRestricted = ['suppliers', 'users', 'reports', 'audit-log'];
    const supplierRestricted = ['inventory', 'checkout', 'suppliers', 'users', 'reports', 'audit-log', 'sales-history'];
    const managerRestricted = ['users'];

    if (role === 'Supplier' && supplierRestricted.includes(viewName)) {
        showToast("Access Denied: Suppliers cannot access this module.", "error");
        return;
    }
    if (role === 'Staff' && staffRestricted.includes(viewName)) {
        showToast("Access Denied: Staff cannot access this module.", "error");
        return;
    }
    if (role === 'Manager' && managerRestricted.includes(viewName)) {
        showToast("Access Denied: Managers cannot access this module.", "error");
        return;
    }

    // 2. Toggle active classes in sidebar links
    DOM.navLinks.forEach(link => {
        if (link.getAttribute('data-target') === viewName) {
            link.classList.add('active');
        } else {
            link.classList.remove('active');
        }
    });

    // 3. Toggle view sections
    document.querySelectorAll('.view-section').forEach(sec => {
        if (sec.id === `view-${viewName}`) {
            sec.classList.add('active');
        } else {
            sec.classList.remove('active');
        }
    });

    state.activeView = viewName;
    sessionStorage.setItem('cims-active-view', viewName);
    
    // 4. Load page-specific data
    switch (viewName) {
        case 'dashboard':
            loadDashboard();
            break;
        case 'inventory':
            loadInventory();
            break;
        case 'checkout':
            loadPOS();
            break;
        case 'purchase-orders':
            state.currentPOFilter = 'All';
            const searchPosInput = document.getElementById('search-pos');
            if (searchPosInput) {
                searchPosInput.value = '';
            }
            const poButtons = document.querySelectorAll('#po-tab-switcher button');
            poButtons.forEach(btn => {
                btn.classList.remove('btn-primary');
                btn.classList.add('btn-secondary');
            });
            if (poButtons.length > 0) {
                poButtons[0].classList.remove('btn-secondary');
                poButtons[0].classList.add('btn-primary');
            }
            loadPurchaseOrders();
            break;
        case 'suppliers':
            loadSuppliers();
            break;
        case 'users':
            loadUsers();
            break;
        case 'reports':
            loadReports();
            break;
        case 'profile':
            loadProfile();
            break;
        case 'sales-history':
            const searchSalesInput = document.getElementById('search-sales-history');
            if (searchSalesInput) searchSalesInput.value = '';
            
            // Sync UI inputs with preserved state.salesFilter
            const filterTypeSelect = document.getElementById('sales-filter-type');
            if (filterTypeSelect) {
                filterTypeSelect.value = state.salesFilter.filterType || '';
                renderFilterInputs();
            }
            loadSalesHistory();
            break;
        case 'audit-log':
            loadAuditLog();
            break;
    }
}

// Enforce UI layout filters based on user role (FR1.4)
function enforceRolePermissions() {
    if (!state.currentUser) return;
    const role = state.currentUser.role;

    // Show/hide navigation tabs
    document.querySelectorAll('.nav-menu .nav-item').forEach(item => {
        const itemRole = item.getAttribute('data-role');
        if (itemRole === 'all') {
            item.style.display = 'block';
        } else if (itemRole === 'admin') {
            item.style.display = (role === 'Administrator') ? 'block' : 'none';
        } else if (itemRole === 'admin-manager') {
            item.style.display = (role === 'Administrator' || role === 'Manager') ? 'block' : 'none';
        } else if (itemRole === 'admin-manager-staff') {
            item.style.display = (role !== 'Supplier') ? 'block' : 'none';
        }
    });

    // Hide edit/create buttons inside views for Staff/Suppliers
    const writeRoles = ['Administrator', 'Manager'];
    const isWriteAuthorized = writeRoles.includes(role);
    
    document.querySelectorAll('[data-role-req]').forEach(el => {
        const reqs = el.getAttribute('data-role-req').split(',');
        if (reqs.includes(role)) {
            el.style.display = 'inline-flex';
        } else {
            el.style.display = 'none';
        }
    });
}

function showLoginScreen() {
    DOM.app.style.display = 'none';
    DOM.loginOverlay.style.display = 'flex';
}

function showAppScreen() {
    DOM.loginOverlay.style.display = 'none';
    DOM.app.style.display = 'flex';
    
    // Set Profile details in Sidebar
    DOM.sidebarFullname.textContent = state.currentUser.fullName;
    DOM.sidebarRole.textContent = state.currentUser.role;
    DOM.sidebarAvatar.textContent = state.currentUser.fullName.charAt(0).toUpperCase();
    
    enforceRolePermissions();
    
    const role = state.currentUser.role;
    const staffRestricted = ['suppliers', 'users', 'reports', 'audit-log'];
    const supplierRestricted = ['inventory', 'checkout', 'suppliers', 'users', 'reports', 'audit-log', 'sales-history'];
    const managerRestricted = ['users'];

    const savedView = sessionStorage.getItem('cims-active-view');
    let targetView = savedView;

    // Validate access to the saved view
    if (targetView) {
        if (role === 'Supplier' && supplierRestricted.includes(targetView)) targetView = null;
        else if (role === 'Staff' && staffRestricted.includes(targetView)) targetView = null;
        else if (role === 'Manager' && managerRestricted.includes(targetView)) targetView = null;
    }

    if (!targetView) {
        targetView = 'dashboard';
    }

    showView(targetView);
}

// === PAGE LOADER LOGICS ===

// 1. Dashboard View
async function loadDashboard() {
    document.getElementById('dashboard-date').textContent = `Today: ${new Date().toLocaleDateString(undefined, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}`;
    
    try {
        let stats;
        let poList = [];
        try {
            poList = await db_api.purchaseOrders.list();
        } catch (poErr) {
            console.error("Failed to load POs list:", poErr);
        }

        const role = state.currentUser.role;
        const labelSuppliers = document.getElementById('label-suppliers');
        const labelSales = document.getElementById('label-sales');
        const labelValuation = document.getElementById('label-valuation');
        
        const cardProducts = document.getElementById('card-products');
        const cardAlertStock = document.getElementById('card-alert-stock');
        const cardSuppliers = document.getElementById('card-suppliers');
        const cardValuation = document.getElementById('card-valuation');
        
        if (role === 'Supplier') {
            if (cardProducts) cardProducts.style.display = 'none';
            if (cardAlertStock) cardAlertStock.style.display = 'none';
            if (cardSuppliers) cardSuppliers.style.display = 'none';
            if (cardValuation) cardValuation.style.display = 'none';
            
            if (labelSales) labelSales.textContent = "Supplied Revenue";
        } else {
            if (cardProducts) cardProducts.style.display = 'block';
            if (cardAlertStock) cardAlertStock.style.display = 'block';
            if (cardSuppliers) cardSuppliers.style.display = 'block';
            if (cardValuation) cardValuation.style.display = 'block';
            
            if (labelSuppliers) labelSuppliers.textContent = "Registered Suppliers";
            if (labelSales) labelSales.textContent = "Sales Revenue";
            if (labelValuation) labelValuation.textContent = "Inventory Valuation";
        }

        stats = await db_api.reports.getDashboardStats();
        
        if (role !== 'Supplier' && parseInt(stats.lowStockCount) > 0) {
            document.getElementById('card-alert-stock').classList.add('alert-glow');
        } else {
            document.getElementById('card-alert-stock').classList.remove('alert-glow');
        }
        
        document.getElementById('stat-products').textContent = stats.totalProducts;
        document.getElementById('stat-lowstock').textContent = stats.lowStockCount;
        document.getElementById('stat-suppliers').textContent = stats.totalSuppliers;
        document.getElementById('stat-sales').textContent = typeof stats.totalSales === 'number' ? `$${stats.totalSales.toFixed(2)}` : stats.totalSales;
        const statValuationEl = document.getElementById('stat-valuation');
        if (statValuationEl) {
            statValuationEl.textContent = `$${parseFloat(stats.inventoryValuation || 0).toFixed(2)}`;
        }

        // Calculate PO status summaries (FR2)
        const poPending = poList.filter(po => po.status === 'Pending').length;
        const poActive = poList.filter(po => ['Accepted', 'Processing', 'Dispatched', 'Delivered'].includes(po.status)).length;
        const poCompleted = poList.filter(po => po.status === 'Completed').length;
        const poRejected = poList.filter(po => po.status === 'Rejected').length;

        document.getElementById('po-summary-pending').textContent = poPending;
        document.getElementById('po-summary-active').textContent = poActive;
        document.getElementById('po-summary-completed').textContent = poCompleted;
        document.getElementById('po-summary-rejected').textContent = poRejected;

        // Dynamic System Notifications Board (FR2 / FR6)
        const notifications = [];
        const rawAlertProducts = await db_api.inventory.getLowStockAlerts();
        let alertProducts = rawAlertProducts;
        if (role === 'Supplier') {
            const supplierId = state.currentUser.supplierId;
            alertProducts = rawAlertProducts.filter(prod => prod.supplierId == supplierId);
        }
        
        let dismissedNotifications = [];
        try {
            const rawDismissed = sessionStorage.getItem('cims-dismissed-notifications');
            dismissedNotifications = rawDismissed ? JSON.parse(rawDismissed) : [];
        } catch (e) {
            dismissedNotifications = [];
        }

        // Low Stock alerts are for Campus Stores only (Remains until stock is replenished)
        if (role !== 'Supplier') {
            alertProducts.forEach(prod => {
                notifications.push({
                    text: `⚠️ <strong>Low Stock Alert:</strong> Product "<strong>${escapeHTML(prod.name)}</strong>" (${formatProductCode(prod.id)}) has dropped below its reorder level. In stock: ${prod.quantity}.`,
                    type: 'warning'
                });
            });
        }

        poList.forEach(po => {
            if (state.currentUser.role === 'Supplier') {
                // 1. New Purchase Order Received (Remains until action taken)
                if (po.status === 'Pending' && po.modified != 1) {
                    notifications.push({
                        text: `🔔 <strong>New Purchase Order Received:</strong> Purchase Order <strong>${po.id}</strong> has been issued to you. Action Required.`,
                        type: 'info'
                    });
                }
                
                // 2. Purchase Order modified (Disappears after a few seconds)
                if (po.status === 'Pending' && po.modified == 1) {
                    const key = `po-modified-${po.id}`;
                    if (!dismissedNotifications.includes(key)) {
                        notifications.push({
                            key: key,
                            text: `✏️ <strong>Purchase Order modified:</strong> Purchase Order <strong>${po.id}</strong> details have been adjusted.`,
                            type: 'warning'
                        });
                    }
                }
                
                // 3. Campus Store accepted delivery confirmation (Disappears after a few seconds)
                if (po.goodsVerified == 1 && po.status !== 'Rejected') {
                    const key = `delivery-accept-${po.id}`;
                    if (!dismissedNotifications.includes(key)) {
                        notifications.push({
                            key: key,
                            text: `✅ <strong>Campus Store accepted delivery confirmation:</strong> Shipment for PO <strong>${po.id}</strong> has been successfully verified/accepted.`,
                            type: 'success'
                        });
                    }
                }
                
                // 4. Payment received (Disappears after a few seconds)
                if (po.paymentSubmitted == 1) {
                    const key = `payment-received-${po.id}`;
                    if (!dismissedNotifications.includes(key)) {
                        notifications.push({
                            key: key,
                            text: `💵 <strong>Payment received:</strong> Invoice payment has been completed and processed for PO <strong>${po.id}</strong>.`,
                            type: 'success'
                        });
                    }
                }

                
                // 6. New message from procurement officer (Disappears after a few seconds)
                if (po.officerMessage && po.officerMessage.trim().length > 0) {
                    const key = `officer-msg-${po.id}-${po.officerMessage}`;
                    if (!dismissedNotifications.includes(key)) {
                        notifications.push({
                            key: key,
                            text: `💬 <strong>New message from procurement officer:</strong> "${escapeHTML(po.officerMessage)}" on PO <strong>${po.id}</strong>.`,
                            type: 'info'
                        });
                    }
                }
            } else if (state.currentUser.role === 'Administrator' || state.currentUser.role === 'Manager' || state.currentUser.role === 'Staff') {
                // 1. Delivered Shipment Pending Goods Verification (Actionable, remains until action is taken)
                if (po.status === 'Delivered' && po.goodsVerified == 0) {
                    notifications.push({
                        text: `📦 <strong>Delivered Shipment Pending:</strong> PO <strong>${po.id}</strong> marked Delivered by supplier. Goods audit verification is required.`,
                        type: 'warning'
                    });
                }
                
                // 2. Invoice Pending Review (Actionable, remains until action is taken)
                if (po.status === 'Delivered' && po.invoiceSubmitted == 1 && po.invoiceApproved == 0) {
                    notifications.push({
                        text: `📄 <strong>Invoice Pending Review:</strong> Supplier submitted billing details for PO <strong>${po.id}</strong>. Approval is required.`,
                        type: 'info'
                    });
                }

                // 3. Purchase Order Accepted (Disappears after a few seconds)
                if (po.status === 'Accepted') {
                    const key = `store-po-accepted-${po.id}`;
                    if (!dismissedNotifications.includes(key)) {
                        notifications.push({
                            key: key,
                            text: `📄 <strong>Purchase Order Accepted:</strong> Supplier has accepted PO <strong>${po.id}</strong>.`,
                            type: 'info'
                        });
                    }
                }

                // 4. Purchase Order Rejected/Cancelled (Disappears after a few seconds)
                if (po.status === 'Rejected') {
                    const key = `store-po-rejected-${po.id}`;
                    if (!dismissedNotifications.includes(key)) {
                        notifications.push({
                            key: key,
                            text: `❌ <strong>Purchase Order Rejected:</strong> Supplier has rejected/cancelled PO <strong>${po.id}</strong>.`,
                            type: 'warning'
                        });
                    }
                }

                // 5. Purchase Order Status changed - Processing / Dispatched (Disappears after a few seconds)
                if (po.status === 'Processing' || po.status === 'Dispatched') {
                    const key = `store-po-status-${po.status}-${po.id}`;
                    if (!dismissedNotifications.includes(key)) {
                        notifications.push({
                            key: key,
                            text: `📦 <strong>Purchase Order Status Update:</strong> PO <strong>${po.id}</strong> status updated to <strong>${po.status}</strong> by supplier.`,
                            type: 'info'
                        });
                    }
                }
            }
        });

        const notifBoard = document.getElementById('dashboard-notifications-board');
        const notifList = document.getElementById('dashboard-notifications-list');
        notifList.innerHTML = '';

        if (notifications.length > 0) {
            notifBoard.style.display = 'block';
            notifications.forEach((n, idx) => {
                const badgeClass = n.type === 'warning' ? 'badge-danger' : (n.type === 'success' ? 'badge-success' : 'badge-primary');
                const rowId = `notif-row-${idx}-${Date.now()}`;
                
                notifList.innerHTML += `
                    <div id="${rowId}" style="display:flex; justify-content:space-between; align-items:center; border-bottom:1px solid rgba(255,255,255,0.05); padding-bottom:8px; margin-bottom:8px; gap: 12px; transition: opacity 0.5s ease-in-out;">
                        <span style="font-size:13px; color: var(--text-primary);">${n.text}</span>
                        <span class="badge ${badgeClass}" style="font-size:9px; white-space:nowrap; flex-shrink:0;">${n.type.toUpperCase()}</span>
                    </div>
                `;
                
                if (n.key) {
                    setTimeout(() => {
                        const el = document.getElementById(rowId);
                        if (el) {
                            el.style.opacity = '0';
                            setTimeout(() => {
                                el.remove();
                                if (!dismissedNotifications.includes(n.key)) {
                                    dismissedNotifications.push(n.key);
                                    try {
                                        sessionStorage.setItem('cims-dismissed-notifications', JSON.stringify(dismissedNotifications));
                                    } catch (e) {}
                                }
                                // Hide container if all remaining items are faded out
                                const activeChildren = Array.from(notifList.children).filter(child => child.style.opacity !== '0');
                                if (activeChildren.length === 0) {
                                    notifBoard.style.display = 'none';
                                }
                            }, 500);
                        }
                    }, 5000); // Fades out after 5 seconds
                }
            });
        } else {
            notifBoard.style.display = 'none';
        }
        
        // Render Recent stock logs
        const tbody = document.getElementById('dashboard-recent-activity');
        tbody.innerHTML = '';
        
        if (stats.recentActivities.length === 0) {
            tbody.innerHTML = `<tr><td colspan="6" style="text-align:center; color:var(--text-muted);">No recent logs.</td></tr>`;
        } else {
            stats.recentActivities.forEach(act => {
                const badge = act.type === 'stock_in' ? 'badge-success' : 'badge-danger';
                const totalAmt = `$${(act.quantity * parseFloat(act.unitPrice || 0)).toFixed(2)}`;
                tbody.innerHTML += `
                    <tr>
                        <td><span class="badge ${badge}">${act.type.replace('_', ' ')}</span></td>
                        <td style="font-weight:500;">${escapeHTML(act.itemName)}</td>
                        <td>${act.quantity}</td>
                        <td style="font-weight:500; color:var(--text-primary);">${totalAmt}</td>
                        <td>${escapeHTML(act.reason)}</td>
                        <td style="font-size:12px; color:var(--text-secondary);">${act.timestamp}</td>
                    </tr>
                `;
            });
        }
        
        // Render Reorder alert widgets on right panel
        const reorderPanel = document.getElementById('dashboard-reorder-panel');
        const gridContainer = document.getElementById('dashboard-grid-container');
        
        // Hide the internal inventory panels for Supplier role, show as grid layout for others
        const supplierPanel = document.getElementById('supplier-upcoming-deliveries-panel');
        const recentActivityPanel = document.getElementById('supplier-recent-activity-panel');
        if (role === 'Supplier') {
            if (gridContainer) gridContainer.style.display = 'none';
            if (supplierPanel) {
                supplierPanel.style.display = 'block';
                const supplierTbody = document.getElementById('supplier-upcoming-deliveries-list');
                if (supplierTbody) {
                    supplierTbody.innerHTML = '';
                    const upcomingPOs = poList.filter(po => ['Accepted', 'Processing', 'Dispatched'].includes(po.status));
                    if (upcomingPOs.length === 0) {
                        supplierTbody.innerHTML = `<tr><td colspan="5" style="text-align:center; padding:24px; color:var(--text-secondary);">No upcoming deliveries.</td></tr>`;
                    } else {
                        upcomingPOs.forEach(po => {
                            let statusBadge = 'badge-primary';
                            if (po.status === 'Processing') statusBadge = 'badge-warning';
                            if (po.status === 'Dispatched') statusBadge = 'badge-success';
                            
                            const expectedDelivery = po.expectedDeliveryDate && po.expectedDeliveryDate !== '0000-00-00 00:00:00' ? po.expectedDeliveryDate : '-';
                            
                            supplierTbody.innerHTML += `
                                <tr>
                                    <td style="font-family:monospace; font-weight:600;">${po.id}</td>
                                    <td>${po.orderDate}</td>
                                    <td>${expectedDelivery}</td>
                                    <td><span class="badge ${statusBadge}">${po.status}</span></td>
                                    <td>
                                        <button class="btn btn-secondary btn-sm" onclick="openPODetailsModal('${po.id}')" style="padding:6px 12px;">View Details</button>
                                    </td>
                                </tr>
                            `;
                        });
                    }
                }
            }
            if (recentActivityPanel) {
                recentActivityPanel.style.display = 'block';
                const timelineContainer = document.getElementById('supplier-recent-activity-timeline');
                if (timelineContainer) {
                    try {
                        const activities = await db_api.reports.listActivities(10);
                        renderActivityTimeline(activities, timelineContainer);
                    } catch (actErr) {
                        console.error("Failed to load activities:", actErr);
                        timelineContainer.innerHTML = `<p style="color:var(--text-secondary); text-align:center;">Failed to load activity feed.</p>`;
                    }
                }
            }
        } else {
            if (supplierPanel) supplierPanel.style.display = 'none';
            if (recentActivityPanel) recentActivityPanel.style.display = 'none';
            if (gridContainer) {
                gridContainer.style.display = 'grid';
                gridContainer.style.gridTemplateColumns = '2fr 1fr';
            }
            if (reorderPanel) reorderPanel.style.display = 'block';
            
            const alertsContainer = document.getElementById('dashboard-stock-alerts-list');
            if (alertsContainer) {
                alertsContainer.innerHTML = '';
                if (alertProducts.length === 0) {
                    alertsContainer.innerHTML = `<div style="text-align:center; padding:24px; color:var(--success);">✨ All products fully stocked.</div>`;
                } else {
                    alertProducts.forEach(prod => {
                        alertsContainer.innerHTML += `
                            <div style="background:rgba(239, 68, 68, 0.08); border:1px solid rgba(239, 68, 68, 0.2); padding:12px 16px; border-radius:var(--border-radius-md); display:flex; justify-content:space-between; align-items:center;">
                                <div>
                                    <div style="font-weight:600; font-size:14px;">${escapeHTML(prod.name)}</div>
                                    <div style="font-size:11px; color:var(--text-secondary); margin-top:2px;">Code: ${formatProductCode(prod.id)}</div>
                                </div>
                                <div style="text-align:right;">
                                    <div style="font-size:14px; font-weight:700; color:var(--danger);">${prod.quantity} <span style="font-size:11px; font-weight:400; color:var(--text-secondary);">in stock</span></div>
                                    <div style="font-size:10px; color:var(--text-muted);">Reorder limit: ${prod.reorderLevel}</div>
                                </div>
                            </div>
                        `;
                    });
                }
            }
        }

        // Auto-refresh setup (FR2)
        if (!state.dashboardInterval) {
            state.dashboardInterval = setInterval(() => {
                if (state.activeView === 'dashboard' && state.currentUser) {
                    loadDashboard();
                }
            }, 30000); // 30 seconds
        }
        
    } catch (e) {
        showToast("Error loading dashboard metrics: " + e.message, "error");
    }
}

// 2. Inventory / Stock Catalog View
// 2. Inventory / Stock Catalog View
async function loadInventory() {
    try {
        state.products = await db_api.inventory.listProducts();
        state.categories = await db_api.inventory.listCategories();
        state.suppliers = await db_api.suppliers.list();
        
        renderCategoryFilters();
        applyInventoryFilters();
        populateProductSelects();
    } catch (e) {
        showToast("Error retrieving inventory catalog: " + e.message, "error");
    }
}

function renderCategoryFilters() {
    const select = document.getElementById('filter-category');
    if (!select) return;
    
    let html = `<option value="all" ${state.activeCategoryFilter === 'all' ? 'selected' : ''}>All Categories</option>`;
    state.categories.forEach(cat => {
        html += `<option value="${cat.id}" ${state.activeCategoryFilter == cat.id ? 'selected' : ''}>${escapeHTML(cat.name)}</option>`;
    });
    
    select.innerHTML = html;
}

window.filterInventoryByCategory = function(catId) {
    state.activeCategoryFilter = catId;
    applyInventoryFilters();
};

window.filterInventoryByStock = function(level) {
    state.activeStockFilter = level;
    applyInventoryFilters();
};

window.applyInventoryFilters = function() {
    let filtered = [...state.products];
    
    // 1. Filter by category
    if (state.activeCategoryFilter !== 'all') {
        filtered = filtered.filter(p => p.categoryId == state.activeCategoryFilter);
    }
    
    // 2. Filter by stock level
    if (state.activeStockFilter === 'instock') {
        filtered = filtered.filter(p => p.quantity > p.reorderLevel);
    } else if (state.activeStockFilter === 'lowstock') {
        filtered = filtered.filter(p => p.quantity > 0 && p.quantity <= p.reorderLevel);
    } else if (state.activeStockFilter === 'outofstock') {
        filtered = filtered.filter(p => p.quantity == 0);
    }
    
    // 3. Filter by search input
    const searchInput = document.getElementById('search-inventory');
    const searchQuery = searchInput ? searchInput.value.trim().toLowerCase() : '';
    if (searchQuery) {
        filtered = filtered.filter(p => 
            p.id.toLowerCase().includes(searchQuery) ||
            p.name.toLowerCase().includes(searchQuery) ||
            p.categoryName.toLowerCase().includes(searchQuery) ||
            p.supplierName.toLowerCase().includes(searchQuery)
        );
    }
    
    renderInventoryTable(filtered);
};

function renderInventoryTable(products) {
    const tbody = document.getElementById('inventory-list-table');
    tbody.innerHTML = '';
    
    if (products.length === 0) {
        tbody.innerHTML = `<tr><td colspan="9" style="text-align:center; padding:30px; color:var(--text-secondary);">No products matching selected filters.</td></tr>`;
        return;
    }

    const role = state.currentUser.role;
    const isWriteAuthorized = ['Administrator', 'Manager'].includes(role);
    
    products.forEach(prod => {
        const isLow = prod.quantity <= prod.reorderLevel;
        const isOut = prod.quantity == 0;
        const qtyColor = isOut ? 'color: var(--danger); font-weight: 700;' : (isLow ? 'color: var(--warning); font-weight: 700;' : 'font-weight: 500;');
        
        let statusBadge = '';
        if (isOut) {
            statusBadge = '<span class="badge badge-danger">Out of Stock</span>';
        } else if (isLow) {
            statusBadge = '<span class="badge badge-warning">Low Stock</span>';
        } else {
            statusBadge = '<span class="badge badge-success">In Stock</span>';
        }

        let actionButtons = '-';
        if (isWriteAuthorized) {
            actionButtons = `
                <div style="display:flex; gap:8px;">
                    <button class="btn btn-secondary btn-sm" onclick="openAdjustStockModal('${prod.id}', '${escapeQuote(prod.name)}', ${prod.quantity})" style="padding:6px 10px;">Adjust</button>
                    <button class="btn btn-secondary btn-sm" onclick="openEditProductModal('${prod.id}')" style="padding:6px 10px; border-color:var(--primary-glow); color:var(--primary);">Edit</button>
                    <button class="btn btn-danger btn-sm" onclick="triggerDeleteProduct('${prod.id}')" style="padding:6px 10px;">Delete</button>
                </div>
            `;
        }

        tbody.innerHTML += `
            <tr class="${isLow ? 'alert-glow-row' : ''}">
                <td style="font-family:monospace; font-weight:600;">${formatProductCode(prod.id)}</td>
                <td style="font-weight:600;">${escapeHTML(prod.name)}</td>
                <td><span class="badge badge-primary">${escapeHTML(prod.categoryName)}</span></td>
                <td>
                    <span style="${qtyColor}">${prod.quantity}</span>
                    ${isOut ? '<span style="color:var(--danger); font-size:10px; font-weight:600; margin-left:4px;">⚠️ OUT</span>' : (isLow ? '<span style="color:var(--warning); font-size:10px; font-weight:600; margin-left:4px;">⚠️ LOW</span>' : '')}
                </td>
                <td>${prod.reorderLevel}</td>
                <td style="font-weight:600;">$${parseFloat(prod.unitPrice).toFixed(2)}</td>
                <td style="font-size:13px; color:var(--text-secondary);">${escapeHTML(prod.supplierName)}</td>
                <td>${statusBadge}</td>
                <td>${actionButtons}</td>
            </tr>
        `;
    });
}

// 3. POS Checkout Panel
async function loadPOS() {
    try {
        state.products = await db_api.inventory.listProducts();
        renderPOSCatalog(state.products);
        renderPOSCart();
    } catch (e) {
        showToast("Error loading products for POS: " + e.message, "error");
    }
}

function renderPOSCatalog(products) {
    const grid = document.getElementById('pos-catalog-grid');
    grid.innerHTML = '';
    
    if (products.length === 0) {
        grid.innerHTML = `<div style="grid-column: 1/-1; text-align:center; padding:40px; color:var(--text-secondary);">No products available.</div>`;
        return;
    }

    products.forEach(prod => {
        // Block out-of-stock items visually from click selection
        const outOfStock = prod.quantity <= 0;
        const opStyle = outOfStock ? 'opacity: 0.5; cursor: not-allowed;' : '';
        
        grid.innerHTML += `
            <div class="catalog-item" style="${opStyle}" onclick="if(${!outOfStock}) addCartItem('${prod.id}')">
                <div class="catalog-item-name">${escapeHTML(prod.name)}</div>
                <div style="display:flex; justify-content:space-between; align-items:center;">
                    <span class="catalog-item-price">$${parseFloat(prod.unitPrice).toFixed(2)}</span>
                    <span class="badge badge-primary" style="font-size:10px;">${escapeHTML(prod.categoryName)}</span>
                </div>
                <div class="catalog-item-stock">
                    <span>Code: ${formatProductCode(prod.id)}</span>
                    <span style="${outOfStock ? 'color:var(--danger);' : ''}">${outOfStock ? 'Out of Stock' : 'Stock: ' + prod.quantity}</span>
                </div>
            </div>
        `;
    });
}

function addCartItem(id) {
    const product = state.products.find(p => p.id === id);
    if (!product) return;
    
    if (state.cart[id]) {
        if (state.cart[id].quantity >= product.quantity) {
            showToast("Cannot add more. Insufficient inventory quantity.", "warning");
            return;
        }
        state.cart[id].quantity += 1;
    } else {
        state.cart[id] = {
            product: product,
            quantity: 1
        };
    }
    
    renderPOSCart();
}

function adjustCartQty(id, delta) {
    if (!state.cart[id]) return;
    
    state.cart[id].quantity += delta;
    
    if (state.cart[id].quantity > state.cart[id].product.quantity) {
        showToast("Insufficient stock for this amount.", "warning");
        state.cart[id].quantity = state.cart[id].product.quantity;
    }
    
    if (state.cart[id].quantity <= 0) {
        delete state.cart[id];
    }
    
    renderPOSCart();
}

function renderPOSCart() {
    const list = document.getElementById('cart-items-list');
    list.innerHTML = '';
    
    const cartKeys = Object.keys(state.cart);
    
    if (cartKeys.length === 0) {
        list.innerHTML = `<p style="color:var(--text-secondary); text-align:center; padding:20px;">Cart is empty. Click catalog items to add.</p>`;
        document.getElementById('cart-total-val').textContent = '$0.00';
        return;
    }
    
    let grandTotal = 0.0;
    
    cartKeys.forEach(id => {
        const item = state.cart[id];
        const subtotal = item.product.unitPrice * item.quantity;
        grandTotal += subtotal;
        
        list.innerHTML += `
            <div class="cart-item">
                <div>
                    <div style="font-weight:600; font-size:14px;">${escapeHTML(item.product.name)}</div>
                    <div style="font-size:12px; color:var(--primary); font-weight:600;">$${parseFloat(item.product.unitPrice).toFixed(2)}</div>
                    <div class="cart-item-qty">
                        <button class="cart-qty-btn" onclick="adjustCartQty('${id}', -1)">-</button>
                        <span style="font-size:13px; font-weight:600; min-width:20px; text-align:center;">${item.quantity}</span>
                        <button class="cart-qty-btn" onclick="adjustCartQty('${id}', 1)">+</button>
                    </div>
                </div>
                <div style="font-weight:700; font-size:15px; text-align:right;">
                    $${subtotal.toFixed(2)}
                </div>
            </div>
        `;
    });
    
    document.getElementById('cart-total-val').textContent = `$${grandTotal.toFixed(2)}`;
}

// POS Checkout execution
async function triggerPOSCheckout() {
    const cartKeys = Object.keys(state.cart);
    if (cartKeys.length === 0) {
        showToast("Your checkout cart is empty.", "warning");
        return;
    }
    
    const itemsPayload = cartKeys.map(id => ({
        itemId: id,
        quantity: state.cart[id].quantity
    }));
    
    try {
        const res = await db_api.sales.checkout(itemsPayload);
        showToast(res.message, "success");
        state.cart = {}; // Empty cart
        loadPOS(); // Reload list

        // Show receipt modal automatically on successful checkout
        if (res.receipt) {
            document.getElementById('receipt-id').textContent = res.receipt.saleId;
            document.getElementById('receipt-date').textContent = res.receipt.timestamp;
            document.getElementById('receipt-cashier').textContent = res.receipt.recordedBy;
            
            const tbody = document.getElementById('receipt-items-body');
            tbody.innerHTML = '';
            
            res.receipt.items.forEach(item => {
                tbody.innerHTML += `
                    <tr>
                        <td style="padding:6px 0; text-align:left; border-bottom:1px dashed #eee;">${escapeHTML(item.itemName)}</td>
                        <td style="padding:6px 0; text-align:center; border-bottom:1px dashed #eee;">${item.quantity}</td>
                        <td style="padding:6px 0; text-align:right; border-bottom:1px dashed #eee;">$${parseFloat(item.totalPrice).toFixed(2)}</td>
                    </tr>
                `;
            });
            
            document.getElementById('receipt-total').textContent = `$${parseFloat(res.receipt.totalAmount).toFixed(2)}`;
            document.getElementById('modal-sale-receipt').style.display = 'flex';
        }
    } catch (e) {
        showToast(e.message, "error");
    }
}

// 4. Purchase Orders (Procurement Lifecycle) View
async function loadPurchaseOrders() {
    try {
        const poList = await db_api.purchaseOrders.list();
        state.purchaseOrders = poList;
        renderPOTable();
    } catch (e) {
        showToast("Error retrieving purchase orders: " + e.message, "error");
    }
}

function renderPOTable(poList = null) {
    if (poList) {
        state.purchaseOrders = poList;
    }
    
    // Filter the list based on state.currentPOFilter
    let filteredList = state.purchaseOrders || [];
    if (state.currentPOFilter === 'Pending') {
        filteredList = filteredList.filter(po => po.status === 'Pending');
    } else if (state.currentPOFilter === 'Active') {
        filteredList = filteredList.filter(po => ['Accepted', 'Processing', 'Dispatched', 'Delivered'].includes(po.status));
    } else if (state.currentPOFilter === 'Completed') {
        filteredList = filteredList.filter(po => po.status === 'Completed');
    } else if (state.currentPOFilter === 'Rejected') {
        filteredList = filteredList.filter(po => po.status === 'Rejected');
    }

    // Apply search input query filter
    const searchInput = document.getElementById('search-pos');
    const query = searchInput ? searchInput.value.toLowerCase().trim() : '';
    if (query) {
        filteredList = filteredList.filter(po => 
            po.id.toLowerCase().includes(query) ||
            po.orderDate.toLowerCase().includes(query) ||
            po.supplierName.toLowerCase().includes(query) ||
            po.status.toLowerCase().includes(query)
        );
    }

    const tbody = document.getElementById('po-list-table');
    tbody.innerHTML = '';
    
    if (filteredList.length === 0) {
        tbody.innerHTML = `<tr><td colspan="7" style="text-align:center; padding:30px; color:var(--text-secondary);">No purchase orders found matching this view.</td></tr>`;
        return;
    }
    
    filteredList.forEach(po => {
        let statusBadge = 'badge-primary';
        if (po.status === 'Completed') statusBadge = 'badge-success';
        if (po.status === 'Rejected') statusBadge = 'badge-danger';
        if (po.status === 'Pending') statusBadge = 'badge-warning';
        
        const invoiceBadge = po.invoiceSubmitted === 1 
            ? (po.invoiceApproved === 1 ? '<span class="badge badge-success">Approved</span>' : '<span class="badge badge-warning">Submitted</span>') 
            : '<span class="badge badge-danger">None</span>';
            
        const paymentBadge = po.paymentSubmitted === 1 ? '<span class="badge badge-success">Paid</span>' : '<span class="badge badge-danger">Unpaid</span>';
        
        tbody.innerHTML += `
            <tr>
                <td style="font-family:monospace; font-weight:600;">${po.id}</td>
                <td>${po.orderDate}</td>
                <td style="font-weight:600;">${escapeHTML(po.supplierName)}</td>
                <td><span class="badge ${statusBadge}">${po.status}</span></td>
                <td>${invoiceBadge}</td>
                <td>${paymentBadge}</td>
                <td>
                    <button class="btn btn-secondary btn-sm" onclick="openPODetailsModal('${po.id}')" style="padding:6px 12px;">View Details</button>
                </td>
            </tr>
        `;
    });
}

window.filterPOTable = function(filterVal, btnElement) {
    state.currentPOFilter = filterVal;
    
    // Toggle active classes on the switcher buttons
    const buttons = document.querySelectorAll('#po-tab-switcher button');
    buttons.forEach(btn => {
        btn.classList.remove('btn-primary');
        btn.classList.add('btn-secondary');
    });
    btnElement.classList.remove('btn-secondary');
    btnElement.classList.add('btn-primary');
    
    renderPOTable();
};

// Detailed PO view with State Machine controllers
async function openPODetailsModal(poId) {
    try {
        const po = await db_api.purchaseOrders.getDetails(poId);
        
        document.getElementById('po-detail-title').textContent = `Purchase Order ${po.id}`;
        document.getElementById('po-detail-subtitle').textContent = `Issued to: ${po.supplierName} on ${po.orderDate}`;
        
        // Status badge
        let badgeClass = 'badge-primary';
        if (po.status === 'Completed') badgeClass = 'badge-success';
        if (po.status === 'Rejected') badgeClass = 'badge-danger';
        if (po.status === 'Pending') badgeClass = 'badge-warning';
        
        document.getElementById('po-detail-status-badge').innerHTML = `<span class="badge ${badgeClass}" style="font-size:14px; padding:6px 14px;">${po.status}</span>`;
        
        // Render Meta details
        const metaGrid = document.getElementById('po-detail-grids');
        metaGrid.innerHTML = `
            <div>
                <p><strong>Supplier Contacts:</strong></p>
                <p style="color:var(--text-secondary); font-size:13px; margin-top:4px;">
                    Contact: ${escapeHTML(po.supplierContact)}<br>
                    Phone: ${escapeHTML(po.supplierPhone)}<br>
                    Email: ${escapeHTML(po.supplierEmail)}
                </p>
            </div>
            <div>
                <p><strong>Fulfillment Summary:</strong></p>
                <p style="color:var(--text-secondary); font-size:13px; margin-top:4px;">
                    Expected Delivery: ${po.expectedDeliveryDate || 'Not specified'}<br>
                    Goods Verified: ${po.goodsVerified == 1 ? '<span style="color:var(--success); font-weight:600;">Yes</span>' : '<span style="color:var(--danger); font-weight:600;">No</span>'}<br>
                    Invoice Approved: ${po.invoiceApproved == 1 ? '<span style="color:var(--success); font-weight:600;">Yes</span>' : '<span style="color:var(--danger); font-weight:600;">No</span>'}
                </p>
            </div>
        `;
        
        if (po.status === 'Rejected' && po.rejectionReason) {
            metaGrid.innerHTML += `
                <div style="grid-column:1/-1; padding:12px; background:var(--danger-glow); border:1px solid var(--danger); border-radius:var(--border-radius-md);">
                    <strong>Rejection/Cancellation Reason:</strong><br>
                    <span style="font-size:13px; color:var(--text-primary);">${escapeHTML(po.rejectionReason)}</span>
                </div>
            `;
        }
        
        if (po.paymentSubmitted == 1) {
            let receiptLink = '';
            if (po.paymentReceipt) {
                receiptLink = `<br><a href="uploads/${po.paymentReceipt}" target="_blank" style="color:var(--primary); font-weight:600; text-decoration:underline; display:inline-block; margin-top:6px;">📄 View Proof of Payment (Receipt)</a>`;
            }
            metaGrid.innerHTML += `
                <div style="grid-column:1/-1; padding:12px; background:var(--success-glow); border:1px solid var(--success); border-radius:var(--border-radius-md); margin-top:12px;">
                    <strong>Payment Confirmation Details:</strong><br>
                    <span style="font-size:13px; color:var(--text-primary);">${escapeHTML(po.paymentDetails)}</span>
                    ${receiptLink}
                </div>
            `;
        }

        // Render Items table
        const itemsBody = document.getElementById('po-detail-items-table');
        itemsBody.innerHTML = '';
        let poTotal = 0.0;
        
        po.items.forEach(item => {
            const cost = item.quantity * item.unitPrice;
            poTotal += cost;
            itemsBody.innerHTML += `
                <tr>
                    <td style="font-family:monospace;">${formatProductCode(item.itemId)}</td>
                    <td style="font-weight:600;">${escapeHTML(item.itemName)}</td>
                    <td>${item.quantity}</td>
                    <td>$${parseFloat(item.unitPrice).toFixed(2)}</td>
                    <td style="font-weight:600;">$${cost.toFixed(2)}</td>
                </tr>
            `;
        });
        
        // Add total row
        itemsBody.innerHTML += `
            <tr style="border-top:2px solid var(--card-border); font-weight:700;">
                <td colspan="4" style="text-align:right;">Grand Total:</td>
                <td>$${poTotal.toFixed(2)}</td>
            </tr>
        `;
        
        // Handle dynamic workflow transition buttons (State Machine rules)
        renderPOWorkflowControls(po);
        
        document.getElementById('modal-po-details').style.display = 'flex';
        
    } catch (e) {
        showToast("Error getting PO details: " + e.message, "error");
    }
}

function renderPOWorkflowControls(po) {
    const workflowPanel = document.getElementById('po-workflow-panel');
    const actionTitle = document.getElementById('workflow-action-title');
    const controls = document.getElementById('workflow-action-controls');
    
    workflowPanel.style.display = 'none';
    controls.innerHTML = '';
    
    const role = state.currentUser.role;
    
    // 1. Pending PO Actions
    if (po.status === 'Pending') {
        if (role === 'Supplier') {
            workflowPanel.style.display = 'block';
            actionTitle.textContent = "Respond to Purchase Order Request";
            controls.innerHTML = `
                <form id="form-respond-po" style="display:flex; flex-direction:column; gap:16px; width:100%;">
                    <div class="form-grid">
                        <div class="form-group">
                            <label>Response Status</label>
                            <select id="po-resp-status" required onchange="toggleRejectionInput(this.value)">
                                <option value="Accepted">Accept Purchase Order</option>
                                <option value="Rejected">Reject Purchase Order</option>
                            </select>
                        </div>
                        <div class="form-group" id="po-resp-date-group">
                            <label>Confirm Delivery Date</label>
                            <input type="date" id="po-resp-delivery" required value="${po.expectedDeliveryDate || ''}">
                        </div>
                    </div>
                    <div class="form-group" id="po-resp-reason-group" style="display:none;">
                        <label>Rejection Reason (Mandatory)</label>
                        <textarea id="po-resp-reason" placeholder="State reason for rejecting..."></textarea>
                    </div>
                    <button class="btn btn-primary btn-sm" type="submit" style="align-self:flex-end;">Submit Response</button>
                </form>
            `;
            
            // Bind PO response handler
            document.getElementById('form-respond-po').addEventListener('submit', async (e) => {
                e.preventDefault();
                const status = document.getElementById('po-resp-status').value;
                const reason = document.getElementById('po-resp-reason').value;
                const date = document.getElementById('po-resp-delivery').value;
                
                try {
                    await db_api.purchaseOrders.respond(po.id, status, reason, date);
                    showToast(`Purchase order response submitted as: ${status}`, "success");
                    document.getElementById('modal-po-details').style.display = 'none';
                    loadPurchaseOrders();
                } catch (err) {
                    showToast(err.message, "error");
                }
            });
        } else if (role === 'Administrator' || role === 'Manager') {
            workflowPanel.style.display = 'block';
            actionTitle.textContent = "Manage Purchase Order Request";
            controls.innerHTML = `
                <button class="btn btn-primary btn-sm" onclick="openEditPOModal('${po.id}')">Edit Purchase Order</button>
                <button class="btn btn-danger btn-sm" onclick="executeCancelPO('${po.id}')">Cancel Purchase Order</button>
            `;
        }
    }
    
    // 2. Supplier Lifecycle (Accepted -> Processing -> Dispatched -> Delivered)
    else if (['Accepted', 'Processing', 'Dispatched'].includes(po.status)) {
        if (role === 'Supplier') {
            workflowPanel.style.display = 'block';
            actionTitle.textContent = "Update Fulfillment Progress";
            
            let nextStatus = 'Processing';
            let btnLabel = 'Start Processing';
            if (po.status === 'Processing') {
                nextStatus = 'Dispatched';
                btnLabel = 'Dispatch Shipment';
            } else if (po.status === 'Dispatched') {
                nextStatus = 'Delivered';
                btnLabel = 'Mark as Delivered';
            }
            
            controls.innerHTML = `
                <button class="btn btn-primary btn-sm" onclick="executePOStatusChange('${po.id}', '${nextStatus}')">${btnLabel}</button>
            `;
        }
    }
    
    // 3. Invoicing, Goods Verification & Completion (Delivered Status)
    else if (po.status === 'Delivered') {
        if (role === 'Supplier') {
            if (po.invoiceSubmitted == 0) {
                workflowPanel.style.display = 'block';
                actionTitle.textContent = "Submit Invoice for Payment";
                controls.innerHTML = `
                    <form id="form-submit-po-invoice" style="display:flex; flex-direction:column; gap:16px; width:100%;">
                        <div class="form-group">
                            <label>Invoice Details / Memo</label>
                            <textarea id="po-invoice-details" required placeholder="Enter bank account details, reference codes, or billing items..."></textarea>
                        </div>
                        <button class="btn btn-primary btn-sm" type="submit" style="align-self:flex-end;">Submit Invoice</button>
                    </form>
                `;
                
                document.getElementById('form-submit-po-invoice').addEventListener('submit', async (e) => {
                    e.preventDefault();
                    const details = document.getElementById('po-invoice-details').value;
                    try {
                        await db_api.purchaseOrders.submitInvoice(po.id, details);
                        showToast("Invoice submitted successfully.", "success");
                        document.getElementById('modal-po-details').style.display = 'none';
                        loadPurchaseOrders();
                    } catch (err) {
                        showToast(err.message, "error");
                    }
                });
            }
        } else if (role === 'Administrator' || role === 'Manager') {
            // Admin/Manager handles verification and completing
            workflowPanel.style.display = 'block';
            actionTitle.textContent = "Delivered Goods Audit & Verification";
            
            let verifyBtn = po.goodsVerified == 0 
                ? `<button class="btn btn-primary btn-sm" onclick="executePOVerification('${po.id}', 'goods')">Verify Goods Received</button>`
                : `<span class="badge badge-success">Goods Verified</span>`;
                
            let invoiceBtn = '';
            if (po.invoiceSubmitted == 1) {
                invoiceBtn = po.invoiceApproved == 0
                    ? `<button class="btn btn-primary btn-sm" onclick="executePOVerification('${po.id}', 'invoice')">Approve Submitted Invoice</button>`
                    : `<span class="badge badge-success">Invoice Approved</span>`;
            } else {
                invoiceBtn = `<span style="color:var(--text-secondary); font-size:13px;">Waiting for supplier invoice submission.</span>`;
            }
            
            controls.innerHTML = `
                <div style="display:flex; gap:16px; align-items:center;">
                    ${verifyBtn}
                    ${invoiceBtn}
                </div>
            `;
        }
    }
    
    // 4. Payment processing (Completed Status)
    else if (po.status === 'Completed') {
        if ((role === 'Administrator' || role === 'Manager') && po.paymentSubmitted == 0) {
            workflowPanel.style.display = 'block';
            actionTitle.textContent = "Submit Payment Details";
            controls.innerHTML = `
                <form id="form-submit-po-payment" style="display:flex; flex-direction:column; gap:16px; width:100%;">
                    <div class="form-group">
                        <label>Receipt Details / Transaction Reference</label>
                        <textarea id="po-payment-details" required placeholder="Enter bank wire reference number or check number..."></textarea>
                    </div>
                    <div class="form-group">
                        <label>Upload Proof of Payment (Receipt File)</label>
                        <input type="file" id="po-payment-receipt" accept="image/*,application/pdf,.doc,.docx" style="font-size: 13px;">
                    </div>
                    <button class="btn btn-primary btn-sm" type="submit" style="align-self:flex-end;">Submit Payment Confirmation</button>
                </form>
            `;
            
            document.getElementById('form-submit-po-payment').addEventListener('submit', async (e) => {
                e.preventDefault();
                const details = document.getElementById('po-payment-details').value;
                const fileInput = document.getElementById('po-payment-receipt');
                const fileObj = fileInput && fileInput.files ? fileInput.files[0] : null;
                
                try {
                    await db_api.purchaseOrders.submitPayment(po.id, details, fileObj);
                    showToast("Payment confirmation and receipt recorded successfully.", "success");
                    document.getElementById('modal-po-details').style.display = 'none';
                    loadPurchaseOrders();
                } catch (err) {
                    showToast(err.message, "error");
                }
            });
        }
    }
}

// Global execution hooks for state machine clicks
window.toggleRejectionInput = function(status) {
    const reasonGroup = document.getElementById('po-resp-reason-group');
    const dateGroup = document.getElementById('po-resp-date-group');
    if (status === 'Rejected') {
        reasonGroup.style.display = 'flex';
        dateGroup.style.display = 'none';
    } else {
        reasonGroup.style.display = 'none';
        dateGroup.style.display = 'flex';
    }
};

window.executeCancelPO = async function(id) {
    if (!confirm("Are you sure you want to cancel this purchase order?")) return;
    try {
        await db_api.purchaseOrders.cancel(id);
        showToast("Purchase order cancelled.", "success");
        document.getElementById('modal-po-details').style.display = 'none';
        loadPurchaseOrders();
    } catch (e) {
        showToast(e.message, "error");
    }
};

window.executePOStatusChange = async function(id, status) {
    try {
        await db_api.purchaseOrders.updateStatus(id, status);
        showToast(`PO status updated to: ${status}`, "success");
        document.getElementById('modal-po-details').style.display = 'none';
        loadPurchaseOrders();
    } catch (e) {
        showToast(e.message, "error");
    }
};

window.executePOVerification = async function(id, type) {
    try {
        const res = await db_api.purchaseOrders.verifyAndComplete(id, type, 1);
        showToast(res.message, "success");
        
        if (res.poStatus === 'Completed') {
            showToast("Purchase Order items successfully received into Inventory stock levels!", "success");
        }
        
        document.getElementById('modal-po-details').style.display = 'none';
        loadPurchaseOrders();
    } catch (e) {
        showToast(e.message, "error");
    }
};

// 5. Suppliers View
async function loadSuppliers() {
    try {
        state.suppliers = await db_api.suppliers.list();
        renderSuppliersTable(state.suppliers);
    } catch (e) {
        showToast("Error retrieving supplier directory: " + e.message, "error");
    }
}

function renderSuppliersTable(suppliers) {
    const tbody = document.getElementById('suppliers-list-table');
    tbody.innerHTML = '';
    
    if (suppliers.length === 0) {
        tbody.innerHTML = `<tr><td colspan="7" style="text-align:center; padding:30px; color:var(--text-secondary);">No suppliers registered in directory.</td></tr>`;
        return;
    }
    
    const role = state.currentUser.role;
    const isWriteAuthorized = ['Administrator', 'Manager'].includes(role);
    
    suppliers.forEach(supp => {
        let actionButtons = '-';
        if (isWriteAuthorized) {
            actionButtons = `
                <div style="display:flex; gap:8px;">
                    <button class="btn btn-secondary btn-sm" onclick="openEditSupplierModal('${supp.id}')" style="padding:6px 10px; border-color:var(--primary-glow); color:var(--primary);">Edit</button>
                    <button class="btn btn-danger btn-sm" onclick="triggerDeleteSupplier('${supp.id}')" style="padding:6px 10px;">Delete</button>
                </div>
            `;
        }

        tbody.innerHTML += `
            <tr>
                <td style="font-family:monospace; font-weight:600;">${formatSupplierCode(supp.id)}</td>
                <td style="font-weight:600;">${escapeHTML(supp.name)}</td>
                <td>${escapeHTML(supp.contact || '-')}</td>
                <td>${escapeHTML(supp.phone || '-')}</td>
                <td>${escapeHTML(supp.email || '-')}</td>
                <td><span class="badge badge-primary">${escapeHTML(supp.category || 'General')}</span></td>
                <td>${actionButtons}</td>
            </tr>
        `;
    });
}

// 6. Users Management View (Admin Only)
async function loadUsers() {
    try {
        const usersList = await db_api.users.list();
        state.usersList = usersList;
        state.suppliers = await db_api.suppliers.list();
        renderUsersTable(usersList);
        populateUserModalSuppliers();
    } catch (e) {
        showToast("Error retrieving users list: " + e.message, "error");
    }
}

function renderUsersTable(users) {
    const tbody = document.getElementById('users-list-table');
    tbody.innerHTML = '';
    
    users.forEach(usr => {
        const isActive = usr.active == 1;
        const activeBadge = isActive 
            ? `<span class="badge badge-success">Active</span>` 
            : `<span class="badge badge-danger">Blocked</span>`;
            
        const toggleBtnLabel = isActive ? 'Block' : 'Activate';
        const toggleClass = isActive ? 'btn-danger' : 'btn-primary';
        
        tbody.innerHTML += `
            <tr>
                <td style="font-family:monospace; font-weight:600;">${escapeHTML(usr.username)}</td>
                <td style="font-weight:600;">${escapeHTML(usr.fullName)}</td>
                <td><span class="badge badge-primary">${usr.role}</span></td>
                <td>${escapeHTML(usr.email)}</td>
                <td>${escapeHTML(usr.phone || '-')}</td>
                <td>${escapeHTML(usr.supplierName || 'Not Linked')}</td>
                <td>${activeBadge}</td>
                <td>
                    <div style="display:flex; gap:8px;">
                        <button class="btn btn-secondary btn-sm" onclick="openEditUserModal('${usr.id}')" style="padding:6px 10px; border-color:var(--primary-glow); color:var(--primary);">Edit</button>
                        <button class="btn ${toggleClass} btn-sm" onclick="triggerToggleUserActive('${usr.id}', ${isActive ? 0 : 1})" style="padding:6px 10px;">${toggleBtnLabel}</button>
                    </div>
                </td>
            </tr>
        `;
    });
}

// 7. Reports & Analytics View
state.currentReportTab = 'valuation';

async function loadReports(tab = null) {
    if (tab) {
        state.currentReportTab = tab;
    }
    
    const tabs = {
        'valuation': 'btn-report-val-tab',
        'sales': 'btn-report-sales-tab',
        'po': 'btn-report-po-tab'
    };
    
    Object.keys(tabs).forEach(t => {
        const btn = document.getElementById(tabs[t]);
        if (t === state.currentReportTab) {
            btn.className = 'btn btn-primary btn-sm';
        } else {
            btn.className = 'btn btn-secondary btn-sm';
        }
    });

    const dateFilters = document.getElementById('reports-date-filters');
    if (state.currentReportTab === 'valuation') {
        dateFilters.style.display = 'none';
        await generateValuationReport();
    } else {
        dateFilters.style.display = 'flex';
        const startInput = document.getElementById('report-start-date');
        const endInput = document.getElementById('report-end-date');
        if (!startInput.value) {
            const d = new Date();
            d.setDate(d.getDate() - 30);
            startInput.value = d.toISOString().split('T')[0];
        }
        if (!endInput.value) {
            endInput.value = new Date().toISOString().split('T')[0];
        }
        
        if (state.currentReportTab === 'sales') {
            await generateSalesReport(startInput.value, endInput.value);
        } else if (state.currentReportTab === 'po') {
            await generatePurchasesReport(startInput.value, endInput.value);
        }
    }
}

async function generateValuationReport() {
    try {
        const report = await db_api.reports.getInventoryReport();
        const thead = document.getElementById('reports-table-head');
        const tbody = document.getElementById('reports-table-body');
        
        thead.innerHTML = `
            <tr>
                <th>Item Code</th>
                <th>Product Name</th>
                <th>Category</th>
                <th>In-Stock Qty</th>
                <th>Unit Price</th>
                <th>Total Valuation</th>
            </tr>
        `;
        tbody.innerHTML = '';
        
        let totalQty = 0;
        let totalVal = 0.0;
        
        report.forEach(row => {
            totalQty += parseInt(row.quantity);
            totalVal += parseFloat(row.totalValuation);
            tbody.innerHTML += `
                <tr>
                    <td style="font-family:monospace; font-weight:600;">${formatProductCode(row.id)}</td>
                    <td style="font-weight:600;">${escapeHTML(row.name)}</td>
                    <td><span class="badge badge-primary">${escapeHTML(row.categoryName)}</span></td>
                    <td>${row.quantity}</td>
                    <td>$${parseFloat(row.unitPrice).toFixed(2)}</td>
                    <td style="font-weight:600; color:var(--primary);">$${parseFloat(row.totalValuation).toFixed(2)}</td>
                </tr>
            `;
        });
        
        tbody.innerHTML += `
            <tr style="border-top:2px solid var(--card-border); font-weight:800; font-size:15px; background:rgba(255,255,255,0.01);">
                <td colspan="3" style="text-align:right;">Calculated Valuation:</td>
                <td>${totalQty} items</td>
                <td>-</td>
                <td style="color:var(--success); font-size:16px;">$${totalVal.toFixed(2)}</td>
            </tr>
        `;
    } catch (e) {
        showToast("Error generating valuation report: " + e.message, "error");
    }
}

async function generateSalesReport(start, end) {
    try {
        const report = await db_api.reports.getSalesReport(start, end);
        const thead = document.getElementById('reports-table-head');
        const tbody = document.getElementById('reports-table-body');
        
        thead.innerHTML = `
            <tr>
                <th>Sale ID</th>
                <th>Date & Time</th>
                <th>Total Revenue</th>
                <th>Recorded By</th>
            </tr>
        `;
        tbody.innerHTML = '';
        
        let totalVal = 0.0;
        
        if (report.length === 0) {
            tbody.innerHTML = `<tr><td colspan="4" style="text-align:center; padding:20px; color:var(--text-muted);">No sales recorded in this period.</td></tr>`;
            return;
        }

        report.forEach((row, index) => {
            totalVal += parseFloat(row.totalAmount);
            const displayId = String(row.id).startsWith('TXN-') ? row.id : `TXN-${String(report.length - index).padStart(3, '0')}`;
            tbody.innerHTML += `
                <tr>
                    <td style="font-family:monospace; font-weight:600; color:var(--primary); cursor:pointer;" onclick="openSaleReceiptModal('${row.id}', '${displayId}')">${displayId}</td>
                    <td>${row.timestamp}</td>
                    <td style="font-weight:600;">$${parseFloat(row.totalAmount).toFixed(2)}</td>
                    <td>${escapeHTML(row.recordedBy)}</td>
                </tr>
            `;
        });
        
        tbody.innerHTML += `
            <tr style="border-top:2px solid var(--card-border); font-weight:800; font-size:15px; background:rgba(255,255,255,0.01);">
                <td colspan="2" style="text-align:right;">Total Sales Revenue:</td>
                <td style="color:var(--success); font-size:16px;">$${totalVal.toFixed(2)}</td>
                <td>-</td>
            </tr>
        `;
    } catch (e) {
        showToast("Error generating sales report: " + e.message, "error");
    }
}

async function generatePurchasesReport(start, end) {
    try {
        const report = await db_api.reports.getPurchasesReport(start, end);
        const thead = document.getElementById('reports-table-head');
        const tbody = document.getElementById('reports-table-body');
        
        thead.innerHTML = `
            <tr>
                <th>PO Code</th>
                <th>Order Date</th>
                <th>Supplier</th>
                <th>Status</th>
                <th>Goods Verified</th>
                <th>Invoice Status</th>
                <th>PO Cost</th>
            </tr>
        `;
        tbody.innerHTML = '';
        
        let totalVal = 0.0;
        
        if (report.length === 0) {
            tbody.innerHTML = `<tr><td colspan="7" style="text-align:center; padding:20px; color:var(--text-muted);">No procurement orders in this period.</td></tr>`;
            return;
        }

        report.forEach(row => {
            const cost = parseFloat(row.totalValuation || 0.0);
            totalVal += cost;
            
            let statusBadge = 'badge-primary';
            if (row.status === 'Completed') statusBadge = 'badge-success';
            if (row.status === 'Rejected') statusBadge = 'badge-danger';
            if (row.status === 'Pending') statusBadge = 'badge-warning';
            
            tbody.innerHTML += `
                <tr>
                    <td style="font-family:monospace; font-weight:600; color:var(--primary); cursor:pointer;" onclick="openPODetailsModal('${row.id}')">${row.id}</td>
                    <td>${row.orderDate}</td>
                    <td style="font-weight:600;">${escapeHTML(row.supplierName)}</td>
                    <td><span class="badge ${statusBadge}">${row.status}</span></td>
                    <td>${row.goodsVerified == 1 ? 'Yes' : 'No'}</td>
                    <td>${row.invoiceApproved == 1 ? 'Approved' : (row.invoiceSubmitted == 1 ? 'Submitted' : 'None')}</td>
                    <td style="font-weight:600;">$${cost.toFixed(2)}</td>
                </tr>
            `;
        });
        
        tbody.innerHTML += `
            <tr style="border-top:2px solid var(--card-border); font-weight:800; font-size:15px; background:rgba(255,255,255,0.01);">
                <td colspan="6" style="text-align:right;">Total Procurement Cost:</td>
                <td style="color:var(--success); font-size:16px;">$${totalVal.toFixed(2)}</td>
            </tr>
        `;
    } catch (e) {
        showToast("Error generating purchases report: " + e.message, "error");
    }
}

// 9. Audit Trail View (FR3.3)
async function loadAuditLog() {
    try {
        const logs = await db_api.inventory.getTransactionsLog();
        // Assign a stable chronological sequential display ID (TRX-001 format) to all logs
        logs.forEach((log, index) => {
            log.displayId = `TRX-${String(logs.length - index).padStart(3, '0')}`;
        });
        state.auditLogs = logs;
        renderAuditLogTable(logs);
    } catch (e) {
        showToast("Error retrieving audit trail: " + e.message, "error");
    }
}

function renderAuditLogTable(logs) {
    const tbody = document.getElementById('audit-log-list-table');
    tbody.innerHTML = '';
    
    if (logs.length === 0) {
        tbody.innerHTML = `<tr><td colspan="9" style="text-align:center; padding:30px; color:var(--text-secondary);">No logs registered in database.</td></tr>`;
        return;
    }
    
    logs.forEach(log => {
        const badge = log.type === 'stock_in' ? 'badge-success' : 'badge-danger';
        tbody.innerHTML += `
            <tr>
                <td style="font-family:monospace; font-size:12px;">${log.displayId || formatTransactionId(log.id)}</td>
                <td style="font-size:12px; color:var(--text-secondary);">${log.timestamp}</td>
                <td><span class="badge ${badge}">${log.type.replace('_', ' ')}</span></td>
                <td style="font-family:monospace; font-weight:600;">${formatProductCode(log.itemId)}</td>
                <td style="font-weight:600;">${escapeHTML(log.itemName)}</td>
                <td>${log.quantity}</td>
                <td>$${parseFloat(log.unitPrice).toFixed(2)}</td>
                <td style="font-weight:500; font-size:13px;">${escapeHTML(log.reason)}</td>
                <td style="font-size:12px; color:var(--text-secondary);">${escapeHTML(log.notes || '-')}</td>
            </tr>
        `;
    });
}

function highlightTerm(text, query) {
    if (!text) return '';
    const escapedText = escapeHTML(text);
    if (!query) return escapedText;
    const escapedQuery = query.replace(/[-\/\\^$*+?.()|[\]{}]/g, '\\$&');
    const regex = new RegExp(`(${escapedQuery})`, 'gi');
    return escapedText.replace(regex, '<mark style="background-color: rgba(255, 235, 59, 0.45); color: inherit; padding: 0 2px; border-radius: 2px;">$1</mark>');
}

function getQuickDateRange(option) {
    const today = new Date();
    const format = (d) => d.toISOString().split('T')[0];
    
    let start, end;
    switch (option) {
        case 'today':
            start = end = today;
            break;
        case 'yesterday':
            const yesterday = new Date(today);
            yesterday.setDate(today.getDate() - 1);
            start = end = yesterday;
            break;
        case 'this_week':
            const currentDay = today.getDay();
            const diff = today.getDate() - currentDay + (currentDay === 0 ? -6 : 1);
            start = new Date(today.setDate(diff));
            end = new Date();
            break;
        case 'this_month':
            start = new Date(today.getFullYear(), today.getMonth(), 1);
            end = new Date();
            break;
        default:
            return { start: '', end: '' };
    }
    return { start: format(start), end: format(end) };
}

async function renderFilterInputs() {
    const container = document.getElementById('filter-input-container');
    if (!container) return;
    container.innerHTML = '';
    
    const type = state.salesFilter.filterType;
    if (!type) return;
    
    if (type === 'date_range') {
        container.innerHTML = `
            <select id="sales-filter-date-quick" class="form-control" style="width: 140px; padding: 8px 12px; font-size: 14px; height: 38px;">
                <option value="custom" ${state.salesFilter.quickDate === 'custom' ? 'selected' : ''}>Custom Range</option>
                <option value="today" ${state.salesFilter.quickDate === 'today' ? 'selected' : ''}>Today</option>
                <option value="yesterday" ${state.salesFilter.quickDate === 'yesterday' ? 'selected' : ''}>Yesterday</option>
                <option value="this_week" ${state.salesFilter.quickDate === 'this_week' ? 'selected' : ''}>This Week</option>
                <option value="this_month" ${state.salesFilter.quickDate === 'this_month' ? 'selected' : ''}>This Month</option>
            </select>
            <input type="date" id="sales-filter-start-date" class="form-control" style="width: 140px; padding: 8px; font-size: 13px; height: 38px;" value="${state.salesFilter.startDate}">
            <span style="font-size: 13px; color: var(--text-secondary);">to</span>
            <input type="date" id="sales-filter-end-date" class="form-control" style="width: 140px; padding: 8px; font-size: 13px; height: 38px;" value="${state.salesFilter.endDate}">
        `;
        
        const quickSelect = document.getElementById('sales-filter-date-quick');
        const startDateInput = document.getElementById('sales-filter-start-date');
        const endDateInput = document.getElementById('sales-filter-end-date');
        
        quickSelect.addEventListener('change', (e) => {
            const val = e.target.value;
            state.salesFilter.quickDate = val;
            if (val !== 'custom') {
                const range = getQuickDateRange(val);
                startDateInput.value = range.start;
                endDateInput.value = range.end;
                state.salesFilter.startDate = range.start;
                state.salesFilter.endDate = range.end;
                startDateInput.disabled = true;
                endDateInput.disabled = true;
            } else {
                startDateInput.disabled = false;
                endDateInput.disabled = false;
            }
        });
        
        if (state.salesFilter.quickDate !== 'custom') {
            startDateInput.disabled = true;
            endDateInput.disabled = true;
        }
        
        startDateInput.addEventListener('input', (e) => { state.salesFilter.startDate = e.target.value; });
        endDateInput.addEventListener('input', (e) => { state.salesFilter.endDate = e.target.value; });
        
    } else if (type === 'txn_id') {
        container.innerHTML = `
            <input type="text" id="sales-filter-txn-id" class="form-control" placeholder="TXN-001" style="width: 180px; padding: 8px 12px; font-size: 14px; height: 38px;" value="${state.salesFilter.filterTxnId}">
        `;
        document.getElementById('sales-filter-txn-id').addEventListener('input', (e) => {
            state.salesFilter.filterTxnId = e.target.value;
        });
        
    } else if (type === 'recorded_by') {
        container.innerHTML = `
            <select id="sales-filter-staff" class="form-control" style="width: 200px; padding: 8px 12px; font-size: 14px; height: 38px;">
                <option value="">Loading staff list...</option>
            </select>
        `;
        try {
            const staffList = await db_api.sales.listStaff();
            const staffSelect = document.getElementById('sales-filter-staff');
            if (staffSelect) {
                staffSelect.innerHTML = '<option value="">-- Select Staff --</option>';
                staffList.forEach(s => {
                    const selected = state.salesFilter.filterStaffId === s.id ? 'selected' : '';
                    staffSelect.innerHTML += `<option value="${s.id}" ${selected}>${escapeHTML(s.fullName)}</option>`;
                });
                staffSelect.addEventListener('change', (e) => {
                    state.salesFilter.filterStaffId = e.target.value;
                });
            }
        } catch (err) {
            showToast("Failed to retrieve staff: " + err.message, "error");
        }
        
    } else if (type === 'revenue_amount') {
        container.innerHTML = `
            <input type="number" id="sales-filter-min-amount" class="form-control" placeholder="Min Amount ($)" min="0" step="0.01" style="width: 140px; padding: 8px 12px; font-size: 14px; height: 38px;" value="${state.salesFilter.minAmount}">
            <span style="font-size: 13px; color: var(--text-secondary);">to</span>
            <input type="number" id="sales-filter-max-amount" class="form-control" placeholder="Max Amount ($)" min="0" step="0.01" style="width: 140px; padding: 8px 12px; font-size: 14px; height: 38px;" value="${state.salesFilter.maxAmount}">
        `;
        document.getElementById('sales-filter-min-amount').addEventListener('input', (e) => {
            state.salesFilter.minAmount = e.target.value;
        });
        document.getElementById('sales-filter-max-amount').addEventListener('input', (e) => {
            state.salesFilter.maxAmount = e.target.value;
        });
    }
}

function initSalesFilters() {
    const filterTypeSelect = document.getElementById('sales-filter-type');
    if (!filterTypeSelect) return;
    
    filterTypeSelect.addEventListener('change', (e) => {
        const val = e.target.value;
        state.salesFilter.filterType = val;
        state.salesFilter.startDate = '';
        state.salesFilter.endDate = '';
        state.salesFilter.quickDate = 'custom';
        state.salesFilter.filterTxnId = '';
        state.salesFilter.filterStaffId = '';
        state.salesFilter.minAmount = '';
        state.salesFilter.maxAmount = '';
        
        renderFilterInputs();
    });
    
    document.getElementById('btn-sales-filter-apply').addEventListener('click', () => {
        const query = document.getElementById('search-sales-history').value;
        loadSalesHistory(query);
    });
    
    document.getElementById('btn-sales-filter-clear').addEventListener('click', () => {
        state.salesFilter = {
            filterType: '',
            startDate: '',
            endDate: '',
            quickDate: 'custom',
            filterTxnId: '',
            filterStaffId: '',
            minAmount: '',
            maxAmount: ''
        };
        filterTypeSelect.value = '';
        const container = document.getElementById('filter-input-container');
        if (container) container.innerHTML = '';
        
        const query = document.getElementById('search-sales-history').value;
        loadSalesHistory(query);
    });
}

// 10. Sales History View (FR7)
async function loadSalesHistory(query = '') {
    try {
        const loader = document.getElementById('sales-filter-loader');
        if (loader) loader.style.display = 'flex';

        const sales = await db_api.sales.list(query, state.salesFilter);
        const tbody = document.getElementById('sales-history-table-body');
        tbody.innerHTML = '';
        
        if (loader) loader.style.display = 'none';
        
        if (sales.length === 0) {
            const hasFilter = state.salesFilter && state.salesFilter.filterType;
            tbody.innerHTML = `<tr><td colspan="5" style="text-align:center; padding:30px; color:var(--text-secondary);">${(query || hasFilter) ? 'No transactions found matching the selected criteria.' : 'No sales recorded yet.'}</td></tr>`;
            return;
        }
        
        sales.forEach((sale, index) => {
            const displayId = sale.id.startsWith('TXN-') ? sale.id : `TXN-${String(sales.length - index).padStart(3, '0')}`;
            
            const highlightedId = highlightTerm(displayId, query);
            const highlightedName = highlightTerm(sale.recorderName, query);
            
            tbody.innerHTML += `
                <tr>
                    <td style="font-family:monospace; font-weight:600; color:var(--primary);">${highlightedId}</td>
                    <td>${sale.timestamp}</td>
                    <td style="font-weight:700;">$${parseFloat(sale.totalAmount).toFixed(2)}</td>
                    <td>${highlightedName}</td>
                    <td>
                        <button class="btn btn-secondary btn-sm" onclick="openSaleReceiptModal('${sale.id}', '${escapeHTML(displayId)}')" style="padding:6px 12px;">View Receipt</button>
                    </td>
                </tr>
            `;
        });
    } catch (e) {
        const loader = document.getElementById('sales-filter-loader');
        if (loader) loader.style.display = 'none';
        showToast("Error retrieving sales history: " + e.message, "error");
    }
}

// Modal Receipt Printing
async function openSaleReceiptModal(saleId, displayId = null) {
    try {
        const sale = await db_api.sales.getDetails(saleId);
        
        document.getElementById('receipt-id').textContent = displayId || (sale.id.startsWith('TXN-') ? sale.id : 'TXN-001');
        document.getElementById('receipt-date').textContent = sale.timestamp;
        document.getElementById('receipt-cashier').textContent = sale.recorderName;
        
        const tbody = document.getElementById('receipt-items-body');
        tbody.innerHTML = '';
        
        sale.items.forEach(item => {
            tbody.innerHTML += `
                <tr>
                    <td style="padding:6px 0; text-align:left; border-bottom:1px dashed #eee;">${escapeHTML(item.itemName)}</td>
                    <td style="padding:6px 0; text-align:center; border-bottom:1px dashed #eee;">${item.quantity}</td>
                    <td style="padding:6px 0; text-align:right; border-bottom:1px dashed #eee;">$${parseFloat(item.totalPrice).toFixed(2)}</td>
                </tr>
            `;
        });
        
        document.getElementById('receipt-total').textContent = `$${parseFloat(sale.totalAmount).toFixed(2)}`;
        
        document.getElementById('modal-sale-receipt').style.display = 'flex';
    } catch (e) {
        showToast("Error retrieving receipt: " + e.message, "error");
    }
}

// 8. My Account Settings View
async function loadProfile() {
    document.getElementById('profile-fullname').value = state.currentUser.fullName;
    document.getElementById('profile-email').value = state.currentUser.username; // Bind email username
    
    const role = state.currentUser.role;
    const suppPanel = document.getElementById('panel-supplier-profile');
    
    if (role === 'Supplier') {
        if (suppPanel) suppPanel.style.display = 'block';
        
        try {
            state.suppliers = await db_api.suppliers.list();
            const comp = state.suppliers.find(s => s.id == state.currentUser.supplierId);
            if (comp) {
                document.getElementById('supp-profile-contact').value = comp.contact || '';
                document.getElementById('supp-profile-phone').value = comp.phone || '';
                document.getElementById('supp-profile-email').value = comp.email || '';
                document.getElementById('supp-profile-address').value = comp.address || '';
            }
        } catch (compErr) {
            console.error("Failed to load supplier profile data:", compErr);
        }
    } else {
        if (suppPanel) suppPanel.style.display = 'none';
    }
    
    // In our sessions database call, we retrieve user profile
    try {
        const usersList = await db_api.users.list();
        const me = usersList.find(u => u.id === state.currentUser.id);
        if (me) {
            document.getElementById('profile-fullname').value = me.fullName;
            document.getElementById('profile-email').value = me.email;
            document.getElementById('profile-phone').value = me.phone || '';
        }
    } catch (e) {
        // Fallback silently if manager list fails
    }
}


// === GLOBAL INTERACTIVE DIALOG MODAL CONTROLLERS ===

// Dynamic dropdown lists loaders
function populateProductSelects() {
    // Populate Categories selects
    const catSelect = document.getElementById('prod-categoryId');
    catSelect.innerHTML = '<option value="">Select Category</option>';
    state.categories.forEach(c => {
        catSelect.innerHTML += `<option value="${c.id}">${escapeHTML(c.name)}</option>`;
    });

    // Populate Suppliers selects
    const suppSelect = document.getElementById('prod-supplierId');
    suppSelect.innerHTML = '<option value="">Select Supplier</option>';
    state.suppliers.forEach(s => {
        suppSelect.innerHTML += `<option value="${s.id}">${escapeHTML(s.name)}</option>`;
    });
}

// 1. Category Modal CRUD
window.openManageCategoriesModal = function() {
    renderCategoryTableRows();
    document.getElementById('modal-categories').style.display = 'flex';
};

async function renderCategoryTableRows() {
    try {
        state.categories = await db_api.inventory.listCategories();
        const tbody = document.getElementById('categories-list-table');
        tbody.innerHTML = '';
        
        state.categories.forEach(c => {
            tbody.innerHTML += `
                <tr>
                    <td style="font-weight:600;">${escapeHTML(c.name)}</td>
                    <td style="font-size:13px; color:var(--text-secondary);">${escapeHTML(c.description || '-')}</td>
                    <td><span class="badge badge-primary">${c.productCount}</span></td>
                    <td>
                        <div style="display:flex; gap:8px;">
                            <button class="btn btn-secondary btn-sm" onclick="editCategoryInline(${c.id}, '${escapeQuote(c.name)}', '${escapeQuote(c.description || '')}')" style="padding:4px 8px;">Edit</button>
                            <button class="btn btn-danger btn-sm" onclick="triggerDeleteCategory(${c.id})" style="padding:4px 8px;">Delete</button>
                        </div>
                    </td>
                </tr>
            `;
        });
    } catch (e) {
        showToast("Error updating categories list: " + e.message, "error");
    }
}

window.editCategoryInline = function(id, name, desc) {
    document.getElementById('category-id').value = id;
    document.getElementById('category-name').value = name;
    document.getElementById('category-description').value = desc;
    document.getElementById('btn-save-category').textContent = 'Update';
    document.getElementById('btn-cancel-edit-category').style.display = 'inline-flex';
};

window.cancelCategoryEdit = function() {
    document.getElementById('category-id').value = '';
    document.getElementById('category-name').value = '';
    document.getElementById('category-description').value = '';
    document.getElementById('btn-save-category').textContent = 'Add';
    document.getElementById('btn-cancel-edit-category').style.display = 'none';
};

window.triggerDeleteCategory = async function(id) {
    if (!confirm("Are you sure you want to delete this category?")) return;
    try {
        const res = await db_api.inventory.deleteCategory(id);
        showToast(res.message, "success");
        renderCategoryTableRows();
        loadInventory();
    } catch (e) {
        showToast(e.message, "error");
    }
};

// 2. Product Modal CRUD
window.openAddProductModal = function() {
    document.getElementById('product-modal-title').textContent = "Register Product";
    document.getElementById('form-product').reset();
    
    // Automatically generate product ID/code (matching INV-001 format) based on existing products
    let maxNum = 0;
    if (state.products && state.products.length > 0) {
        state.products.forEach(p => {
            if (p.id && p.id.startsWith('INV')) {
                const numStr = p.id.includes('-') ? p.id.substring(4) : p.id.substring(3);
                const num = parseInt(numStr, 10);
                if (!isNaN(num) && num > maxNum) {
                    maxNum = num;
                }
            }
        });
    }
    const nextNum = maxNum + 1;
    const autoId = 'INV-' + String(nextNum).padStart(3, '0');

    document.getElementById('prod-id').value = autoId;
    document.getElementById('prod-id').readOnly = false;
    document.getElementById('prod-qty-group').style.display = 'flex';
    document.getElementById('prod-quantity').required = true;
    
    document.getElementById('modal-product').style.display = 'flex';
};

window.openEditProductModal = function(id) {
    const prod = state.products.find(p => p.id === id);
    if (!prod) return;
    
    document.getElementById('product-modal-title').textContent = `Edit Product ${prod.id}`;
    document.getElementById('prod-id').value = prod.id;
    document.getElementById('prod-id').readOnly = true;
    document.getElementById('prod-name').value = prod.name;
    document.getElementById('prod-categoryId').value = prod.categoryId;
    document.getElementById('prod-supplierId').value = prod.supplierId;
    document.getElementById('prod-unitPrice').value = prod.unitPrice;
    document.getElementById('prod-reorderLevel').value = prod.reorderLevel;
    document.getElementById('prod-description').value = prod.description || '';
    
    // Hide quantity field during edits (quantity adjustments are tracked separately via Audit Adjustments)
    document.getElementById('prod-qty-group').style.display = 'none';
    document.getElementById('prod-quantity').required = false;
    
    document.getElementById('modal-product').style.display = 'flex';
};

window.triggerDeleteProduct = async function(id) {
    if (!confirm("Are you sure you want to delete this product? All historical transactions logs will be deleted. Do you wish to continue?")) return;
    try {
        const res = await db_api.inventory.deleteProduct(id);
        showToast(res.message, "success");
        loadInventory();
    } catch (e) {
        showToast(e.message, "error");
    }
};

// Adjust stock quantity modal
window.openAdjustStockModal = function(id, name, qty) {
    document.getElementById('adjust-prod-id').value = id;
    document.getElementById('adjust-prod-title').textContent = `${name} (Current stock: ${qty})`;
    document.getElementById('adjust-quantity').value = qty;
    document.getElementById('adjust-reason').value = '';
    document.getElementById('adjust-notes').value = '';
    document.getElementById('modal-adjust-stock').style.display = 'flex';
};

// 3. Supplier Modal CRUD
window.openAddSupplierModal = function() {
    document.getElementById('supplier-modal-title').textContent = "Register Supplier";
    document.getElementById('form-supplier').reset();
    
    // Automatically generate supplier ID/code (matching SUP001 format) based on existing suppliers
    let maxNum = 0;
    if (state.suppliers && state.suppliers.length > 0) {
        state.suppliers.forEach(s => {
            if (s.id && s.id.startsWith('SUP')) {
                const numStr = s.id.includes('-') ? s.id.substring(4) : s.id.substring(3);
                const num = parseInt(numStr, 10);
                if (!isNaN(num) && num > maxNum) {
                    maxNum = num;
                }
            }
        });
    }
    const nextNum = maxNum + 1;
    const autoId = 'SUP-' + String(nextNum).padStart(3, '0');

    document.getElementById('supp-id').value = autoId;
    document.getElementById('supp-id').readOnly = false;
    document.getElementById('modal-supplier').style.display = 'flex';
};

window.openEditSupplierModal = function(id) {
    const supp = state.suppliers.find(s => s.id === id);
    if (!supp) return;
    
    document.getElementById('supplier-modal-title').textContent = `Edit Supplier ${supp.id}`;
    document.getElementById('supp-id').value = supp.id;
    document.getElementById('supp-id').readOnly = true;
    document.getElementById('supp-name').value = supp.name;
    document.getElementById('supp-contact').value = supp.contact || '';
    document.getElementById('supp-category').value = supp.category || '';
    document.getElementById('supp-phone').value = supp.phone || '';
    document.getElementById('supp-email').value = supp.email || '';
    document.getElementById('supp-address').value = supp.address || '';
    
    document.getElementById('modal-supplier').style.display = 'flex';
};

window.triggerDeleteSupplier = async function(id) {
    if (!confirm("Are you sure you want to delete this supplier?")) return;
    try {
        const res = await db_api.suppliers.delete(id);
        showToast(res.message, "success");
        loadSuppliers();
    } catch (e) {
        showToast(e.message, "error");
    }
};

// 4. Users Modal CRUD (Admin)
window.populateUserModalSuppliers = function() {
    const userSuppSelect = document.getElementById('user-supplierId');
    userSuppSelect.innerHTML = '<option value="">Select Supplier Account</option>';
    state.suppliers.forEach(s => {
        userSuppSelect.innerHTML += `<option value="${s.id}">${escapeHTML(s.name)}</option>`;
    });
};

window.openAddUserModal = function() {
    document.getElementById('user-modal-title').textContent = "Register User Account";
    document.getElementById('form-user').reset();
    document.getElementById('user-edit-id').value = '';
    document.getElementById('user-username').readOnly = false;
    document.getElementById('user-password').required = true;
    document.getElementById('user-password-label').textContent = 'Password';
    document.getElementById('user-password-help').style.display = 'none';
    document.getElementById('user-supplierId-group').style.display = 'none';
    
    document.getElementById('modal-user').style.display = 'flex';
};

window.openEditUserModal = async function(id) {
    try {
        const usersList = await db_api.users.list();
        const usr = usersList.find(u => u.id === id);
        if (!usr) return;
        
        document.getElementById('user-modal-title').textContent = `Edit User ${usr.username}`;
        document.getElementById('user-edit-id').value = usr.id;
        document.getElementById('user-username').value = usr.username;
        document.getElementById('user-username').readOnly = false;
        document.getElementById('user-fullName').value = usr.fullName;
        document.getElementById('user-email').value = usr.email;
        document.getElementById('user-phone').value = usr.phone || '';
        document.getElementById('user-role').value = usr.role;
        
        // Handle supplier selection link display
        const suppGroup = document.getElementById('user-supplierId-group');
        if (usr.role === 'Supplier') {
            suppGroup.style.display = 'flex';
            document.getElementById('user-supplierId').value = usr.supplierId || '';
        } else {
            suppGroup.style.display = 'none';
        }
        
        // Password fields are optional during edit
        document.getElementById('user-password').required = false;
        document.getElementById('user-password').value = '';
        document.getElementById('user-password-label').textContent = 'Reset Password (Optional)';
        document.getElementById('user-password-help').style.display = 'block';
        
        document.getElementById('modal-user').style.display = 'flex';
    } catch (e) {
        showToast(e.message, "error");
    }
};

window.triggerToggleUserActive = async function(id, active) {
    try {
        const res = await db_api.users.toggleActive(id, active);
        showToast(res.message, "success");
        loadUsers();
    } catch (e) {
        showToast(e.message, "error");
    }
};

// 5. Issue Purchase Order Form (PO Items list dynamic adder)
window.openNewPOModal = async function() {
    try {
        state.products = await db_api.inventory.listProducts();
        state.suppliers = await db_api.suppliers.list();
        
        // Populate suppliers
        const poSuppSelect = document.getElementById('po-supplierId');
        poSuppSelect.innerHTML = '<option value="">Select Supplier</option>';
        state.suppliers.forEach(s => {
            poSuppSelect.innerHTML += `<option value="${s.id}">${escapeHTML(s.name)}</option>`;
        });
        
        poSuppSelect.onchange = function() {
            updateAllPOItemSelects();
        };
        
        // Clear items container and append first item row
        document.getElementById('po-items-rows-container').innerHTML = '';
        addPOItemRow();
        document.getElementById('po-officerMessage').value = '';
        
        document.getElementById('modal-new-po').style.display = 'flex';
    } catch (e) {
        showToast("Error initializing purchase order fields: " + e.message, "error");
    }
};

window.addPOItemRow = function() {
    const container = document.getElementById('po-items-rows-container');
    const rowId = `po-row-${Date.now()}`;
    
    const filteredProducts = getFilteredProductsForPO();
    let options = '<option value="">Select Item</option>';
    filteredProducts.forEach(p => {
        options += `<option value="${p.id}" data-price="${p.unitPrice}">${escapeHTML(p.name)} (${p.id})</option>`;
    });

    const row = document.createElement('div');
    row.className = 'po-item-row';
    row.id = rowId;
    row.innerHTML = `
        <div class="form-group">
            <label>Product Item</label>
            <select class="po-item-select" required onchange="poItemSelectChange(this, '${rowId}')">
                ${options}
            </select>
        </div>
        <div class="form-group">
            <label>Quantity</label>
            <input type="number" class="po-item-qty" required min="1" value="10">
        </div>
        <div class="form-group">
            <label>Unit Cost Price ($)</label>
            <input type="number" class="po-item-cost" required min="0" step="0.01" placeholder="0.00">
        </div>
        <button class="btn btn-danger btn-sm" type="button" onclick="document.getElementById('${rowId}').remove()" style="padding:10px 12px; margin-bottom:1px;">Delete</button>
    `;
    container.appendChild(row);
};

window.getFilteredProductsForPO = function() {
    const supplierId = document.getElementById('po-supplierId').value;
    if (!supplierId) {
        return state.products;
    }
    return state.products.filter(p => p.supplierId === supplierId);
};

window.updateAllPOItemSelects = function() {
    const supplierId = document.getElementById('po-supplierId').value;
    const filteredProducts = getFilteredProductsForPO();
    
    const rows = document.querySelectorAll('.po-item-row');
    rows.forEach(row => {
        const select = row.querySelector('.po-item-select');
        const currentValue = select.value;
        
        let options = '<option value="">Select Item</option>';
        filteredProducts.forEach(p => {
            options += `<option value="${p.id}" data-price="${p.unitPrice}">${escapeHTML(p.name)} (${p.id})</option>`;
        });
        
        select.innerHTML = options;
        
        // If the previously selected product is still in the filtered list, restore it
        const hasProduct = filteredProducts.some(p => p.id === currentValue);
        if (hasProduct) {
            select.value = currentValue;
        } else {
            select.value = '';
            row.querySelector('.po-item-cost').value = '';
        }
    });
};

window.poItemSelectChange = function(select, rowId) {
    const opt = select.options[select.selectedIndex];
    const price = opt.getAttribute('data-price') || '0.00';
    const row = document.getElementById(rowId);
    row.querySelector('.po-item-cost').value = parseFloat(price).toFixed(2);
    
    // Auto-match supplier if different
    const productId = select.value;
    if (productId) {
        const prod = state.products.find(p => p.id === productId);
        if (prod && prod.supplierId) {
            const supplierSelect = document.getElementById('po-supplierId');
            if (supplierSelect.value !== prod.supplierId) {
                supplierSelect.value = prod.supplierId;
                updateAllPOItemSelects();
            }
        }
    }
};

window.openEditPOModal = async function(poId) {
    try {
        const po = await db_api.purchaseOrders.getDetails(poId);
        state.products = await db_api.inventory.listProducts();
        state.suppliers = await db_api.suppliers.list();
        
        document.getElementById('modal-po-details').style.display = 'none';
        
        const poSuppSelect = document.getElementById('po-supplierId');
        poSuppSelect.innerHTML = '<option value="">Select Supplier</option>';
        state.suppliers.forEach(s => {
            poSuppSelect.innerHTML += `<option value="${s.id}">${escapeHTML(s.name)}</option>`;
        });
        
        poSuppSelect.value = po.supplierId;
        
        poSuppSelect.onchange = function() {
            updateAllPOItemSelects();
        };
        
        if (po.expectedDeliveryDate) {
            document.getElementById('po-expectedDeliveryDate').value = po.expectedDeliveryDate.split(' ')[0];
        } else {
            document.getElementById('po-expectedDeliveryDate').value = '';
        }
        
        document.getElementById('po-officerMessage').value = po.officerMessage || '';
        
        const container = document.getElementById('po-items-rows-container');
        container.innerHTML = '';
        
        po.items.forEach((item, index) => {
            const rowId = `po-row-edit-${index}-${Date.now()}`;
            
            let options = '<option value="">Select Item</option>';
            const filteredProducts = state.products.filter(p => p.supplierId === po.supplierId);
            filteredProducts.forEach(p => {
                const selected = p.id === item.itemId ? 'selected' : '';
                options += `<option value="${p.id}" data-price="${p.unitPrice}" ${selected}>${escapeHTML(p.name)} (${p.id})</option>`;
            });

            const row = document.createElement('div');
            row.className = 'po-item-row';
            row.id = rowId;
            row.innerHTML = `
                <div class="form-group">
                    <label>Product Item</label>
                    <select class="po-item-select" required onchange="poItemSelectChange(this, '${rowId}')">
                        ${options}
                    </select>
                </div>
                <div class="form-group">
                    <label>Quantity</label>
                    <input type="number" class="po-item-qty" required min="1" value="${item.quantity}">
                </div>
                <div class="form-group">
                    <label>Unit Cost Price ($)</label>
                    <input type="number" class="po-item-cost" required min="0" step="0.01" value="${parseFloat(item.unitPrice).toFixed(2)}">
                </div>
                <button class="btn btn-danger btn-sm" type="button" onclick="document.getElementById('${rowId}').remove()" style="padding:10px 12px; margin-bottom:1px;">Delete</button>
            `;
            container.appendChild(row);
        });
        
        document.getElementById('form-po').setAttribute('data-edit-po-id', poId);
        document.getElementById('modal-new-po').style.display = 'flex';
        
    } catch (e) {
        showToast("Error opening PO edit mode: " + e.message, "error");
    }
};


// === FORMS SUBMISSION & EVENT BINDINGS ===

function initEventHandlers() {
    // 1. Navigation clicks
    DOM.navLinks.forEach(link => {
        link.addEventListener('click', (e) => {
            const target = link.getAttribute('data-target');
            showView(target);
        });
    });

    // 2. Sign Out
    DOM.logoutTrigger.addEventListener('click', async () => {
        if (!confirm("Are you sure you want to sign out?")) return;
        try {
            await db_api.auth.logout();
            if (state.dashboardInterval) {
                clearInterval(state.dashboardInterval);
                state.dashboardInterval = null;
            }
            state.currentUser = null;
            state.dismissedNotifications = [];
            localStorage.removeItem('cims-active-view');
            sessionStorage.removeItem('cims-active-view');
            sessionStorage.removeItem('cims-dismissed-notifications');
            showToast("Successfully signed out.", "success");
            showLoginScreen();
        } catch (e) {
            showToast(e.message, "error");
        }
    });

    // 3. Login Form Submit
    document.getElementById('form-login').addEventListener('submit', async (e) => {
        e.preventDefault();
        const username = document.getElementById('login-username').value;
        const pass = document.getElementById('login-password').value;
        
        try {
            const res = await db_api.auth.login(username, pass);
            state.currentUser = res.user;
            showToast(res.message, "success");
            showAppScreen();
        } catch (err) {
            showToast(err.message, "error");
        }
    });

    // 4. Modal Close Triggers
    document.querySelectorAll('.close-modal, .close-modal-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            document.querySelectorAll('.modal-overlay').forEach(mod => mod.style.display = 'none');
        });
    });

    // Close on overlay click
    document.querySelectorAll('.modal-overlay').forEach(mod => {
        mod.addEventListener('click', (e) => {
            if (e.target === mod) mod.style.display = 'none';
        });
    });

    // 5. Category modal form submit
    document.getElementById('form-category').addEventListener('submit', async (e) => {
        e.preventDefault();
        const id = document.getElementById('category-id').value;
        const name = document.getElementById('category-name').value;
        const desc = document.getElementById('category-description').value;
        
        try {
            if (id) {
                const res = await db_api.inventory.updateCategory(id, name, desc);
                showToast(res.message, "success");
            } else {
                const res = await db_api.inventory.createCategory(name, desc);
                showToast(res.message, "success");
            }
            cancelCategoryEdit();
            renderCategoryTableRows();
            loadInventory();
        } catch (err) {
            showToast(err.message, "error");
        }
    });
    
    document.getElementById('btn-cancel-edit-category').addEventListener('click', cancelCategoryEdit);
    
    // 6. Product form submit
    document.getElementById('form-product').addEventListener('submit', async (e) => {
        e.preventDefault();
        
        let productId = document.getElementById('prod-id').value.trim();
        if (productId && productId.startsWith('INV') && !productId.includes('-')) {
            productId = 'INV-' + productId.substring(3);
        }
        
        const payload = {
            id: productId,
            name: document.getElementById('prod-name').value,
            categoryId: document.getElementById('prod-categoryId').value,
            supplierId: document.getElementById('prod-supplierId').value,
            unitPrice: document.getElementById('prod-unitPrice').value,
            reorderLevel: document.getElementById('prod-reorderLevel').value,
            quantity: document.getElementById('prod-quantity').value,
            description: document.getElementById('prod-description').value
        };
        
        const isEdit = document.getElementById('prod-id').readOnly;
        
        try {
            let res;
            if (isEdit) {
                res = await db_api.inventory.updateProduct(payload);
            } else {
                res = await db_api.inventory.createProduct(payload);
            }
            showToast(res.message, "success");
            document.getElementById('modal-product').style.display = 'none';
            loadInventory();
        } catch (err) {
            showToast(err.message, "error");
        }
    });

    // 7. Adjust Stock form submit
    document.getElementById('form-adjust-stock').addEventListener('submit', async (e) => {
        e.preventDefault();
        const id = document.getElementById('adjust-prod-id').value;
        const qty = document.getElementById('adjust-quantity').value;
        const reason = document.getElementById('adjust-reason').value;
        const notes = document.getElementById('adjust-notes').value;
        
        try {
            const res = await db_api.inventory.adjustStock(id, qty, reason, notes);
            showToast(res.message, "success");
            document.getElementById('modal-adjust-stock').style.display = 'none';
            loadInventory();
        } catch (err) {
            showToast(err.message, "error");
        }
    });

    // 8. Supplier form submit
    document.getElementById('form-supplier').addEventListener('submit', async (e) => {
        e.preventDefault();
        
        let supplierId = document.getElementById('supp-id').value.trim();
        if (supplierId && supplierId.startsWith('SUP') && !supplierId.includes('-')) {
            supplierId = 'SUP-' + supplierId.substring(3);
        }
        
        const payload = {
            id: supplierId,
            name: document.getElementById('supp-name').value,
            contact: document.getElementById('supp-contact').value,
            category: document.getElementById('supp-category').value,
            phone: document.getElementById('supp-phone').value,
            email: document.getElementById('supp-email').value,
            address: document.getElementById('supp-address').value
        };
        
        const isEdit = document.getElementById('supp-id').readOnly;
        
        try {
            let res;
            if (isEdit) {
                res = await db_api.suppliers.update(payload);
            } else {
                res = await db_api.suppliers.create(payload);
            }
            showToast(res.message, "success");
            document.getElementById('modal-supplier').style.display = 'none';
            loadSuppliers();
        } catch (err) {
            showToast(err.message, "error");
        }
    });

    // 9. User Account form submit
    document.getElementById('form-user').addEventListener('submit', async (e) => {
        e.preventDefault();
        const id = document.getElementById('user-edit-id').value;
        const payload = {
            id: id,
            username: document.getElementById('user-username').value,
            fullName: document.getElementById('user-fullName').value,
            email: document.getElementById('user-email').value,
            phone: document.getElementById('user-phone').value,
            role: document.getElementById('user-role').value,
            supplierId: document.getElementById('user-supplierId').value,
            password: document.getElementById('user-password').value
        };
        
        if (!validateEmailFormat(payload.email)) {
            showToast("Invalid email address format.", "warning");
            return;
        }

        if (!id || payload.password) {
            const strength = validatePasswordStrength(payload.password);
            if (strength !== true) {
                showToast(strength, "warning");
                return;
            }
        }
        
        try {
            let res;
            if (id) {
                res = await db_api.users.update(payload);
            } else {
                res = await db_api.users.create(payload);
            }
            showToast(res.message, "success");
            document.getElementById('modal-user').style.display = 'none';
            loadUsers();
        } catch (err) {
            showToast(err.message, "error");
        }
    });

    // Dynamically show/hide Supplier Select list based on chosen User Role inside User creation form
    document.getElementById('user-role').addEventListener('change', (e) => {
        const suppGroup = document.getElementById('user-supplierId-group');
        if (e.target.value === 'Supplier') {
            suppGroup.style.display = 'flex';
        } else {
            suppGroup.style.display = 'none';
            document.getElementById('user-supplierId').value = '';
        }
    });

    // Auto-fill user details when linking to a supplier profile
    document.getElementById('user-supplierId').addEventListener('change', (e) => {
        const suppId = e.target.value;
        if (suppId && state.suppliers) {
            const supp = state.suppliers.find(s => s.id === suppId);
            if (supp) {
                if (supp.name) {
                    document.getElementById('user-fullName').value = supp.name;
                }
                if (supp.email) {
                    document.getElementById('user-email').value = supp.email;
                }
                if (supp.phone) {
                    document.getElementById('user-phone').value = supp.phone;
                }
            }
        }
    });

    // 10. Issue Purchase Order Submit
    document.getElementById('form-po').addEventListener('submit', async (e) => {
        e.preventDefault();
        const supplierId = document.getElementById('po-supplierId').value;
        const date = document.getElementById('po-expectedDeliveryDate').value;
        
        // Assemble PO items from dynamic DOM rows
        const itemRows = document.querySelectorAll('.po-item-row');
        const items = [];
        let valid = true;
        
        itemRows.forEach(row => {
            const itemId = row.querySelector('.po-item-select').value;
            const quantity = parseInt(row.querySelector('.po-item-qty').value);
            const unitPrice = parseFloat(row.querySelector('.po-item-cost').value);
            
            if (!itemId || quantity <= 0 || unitPrice < 0) {
                valid = false;
                return;
            }
            
            items.push({ itemId, quantity, unitPrice });
        });
        
        if (!valid || items.length === 0) {
            showToast("Please select valid products, quantities, and cost values for order items.", "warning");
            return;
        }
        
        const isEdit = document.getElementById('form-po').getAttribute('data-edit-po-id');
        const officerMessage = document.getElementById('po-officerMessage').value;
        
        try {
            let res;
            if (isEdit) {
                res = await db_api.purchaseOrders.update(isEdit, supplierId, date, items, officerMessage);
            } else {
                res = await db_api.purchaseOrders.create(supplierId, date, items, officerMessage);
            }
            showToast(res.message, "success");
            document.getElementById('modal-new-po').style.display = 'none';
            document.getElementById('form-po').removeAttribute('data-edit-po-id');
            loadPurchaseOrders();
        } catch (err) {
            showToast(err.message, "error");
        }
    });

    document.getElementById('btn-po-add-item-row').addEventListener('click', addPOItemRow);

    // 11. Profile Update Submission
    document.getElementById('form-update-profile').addEventListener('submit', async (e) => {
        e.preventDefault();
        const payload = {
            fullName: document.getElementById('profile-fullname').value,
            email: document.getElementById('profile-email').value,
            phone: document.getElementById('profile-phone').value
        };
        if (!validateEmailFormat(payload.email)) {
            showToast("Invalid email address format.", "warning");
            return;
        }
        try {
            const res = await db_api.users.updateProfile(payload);
            showToast(res.message, "success");
            
            // Reload user session details
            const session = await db_api.auth.checkSession();
            state.currentUser = session.user;
            DOM.sidebarFullname.textContent = state.currentUser.fullName;
        } catch (err) {
            showToast(err.message, "error");
        }
    });

    // 21. Supplier Profile Update Submission
    const suppProfileForm = document.getElementById('form-update-supplier-profile');
    if (suppProfileForm) {
        suppProfileForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            const payload = {
                contact: document.getElementById('supp-profile-contact').value,
                phone: document.getElementById('supp-profile-phone').value,
                email: document.getElementById('supp-profile-email').value,
                address: document.getElementById('supp-profile-address').value
            };
            if (!validateEmailFormat(payload.email)) {
                showToast("Invalid email address format.", "warning");
                return;
            }
            try {
                const res = await db_api.suppliers.update(payload);
                showToast(res.message, "success");
                loadProfile();
            } catch (err) {
                showToast(err.message, "error");
            }
        });
    }

    // 12. Change Password Submission
    document.getElementById('form-change-password').addEventListener('submit', async (e) => {
        e.preventDefault();
        const current = document.getElementById('chg-pass-current').value;
        const newPass = document.getElementById('chg-pass-new').value;
        const confirm = document.getElementById('chg-pass-confirm').value;
        
        if (newPass !== confirm) {
            showToast("New passwords do not match.", "warning");
            return;
        }

        const strength = validatePasswordStrength(newPass);
        if (strength !== true) {
            showToast(strength, "warning");
            return;
        }
        
        try {
            const res = await db_api.auth.changePassword(current, newPass);
            showToast(res.message, "success");
            document.getElementById('form-change-password').reset();
        } catch (err) {
            showToast(err.message, "error");
        }
    });

    // Forgot password modal triggers
    document.getElementById('btn-forgot-password-trigger').addEventListener('click', () => {
        document.getElementById('modal-forgot-password').style.display = 'flex';
        document.getElementById('reset-token-demo-panel').style.display = 'none';
        document.getElementById('form-forgot-pass').reset();
    });

    document.getElementById('form-forgot-pass').addEventListener('submit', async (e) => {
        e.preventDefault();
        const email = document.getElementById('forgot-email').value;
        if (!validateEmailFormat(email)) {
            showToast("Invalid email address format.", "warning");
            return;
        }
        try {
            const res = await db_api.auth.forgotPassword(email);
            showToast(res.message, "success");
            
            // For demo visibility
            if (res.demoToken) {
                document.getElementById('reset-token-demo-panel').style.display = 'block';
                document.getElementById('demo-reset-token-val').textContent = res.demoToken;
                document.getElementById('reset-token').value = res.demoToken;
            }
        } catch (err) {
            showToast(err.message, "error");
        }
    });

    document.getElementById('form-reset-pass').addEventListener('submit', async (e) => {
        e.preventDefault();
        const email = document.getElementById('forgot-email').value;
        const token = document.getElementById('reset-token').value;
        const newPassword = document.getElementById('reset-new-password').value;
        
        if (!validateEmailFormat(email)) {
            showToast("Invalid email address format.", "warning");
            return;
        }
        
        const strength = validatePasswordStrength(newPassword);
        if (strength !== true) {
            showToast(strength, "warning");
            return;
        }

        try {
            const res = await db_api.auth.resetPassword(email, token, newPassword);
            showToast(res.message, "success");
            document.getElementById('modal-forgot-password').style.display = 'none';
        } catch (err) {
            showToast(err.message, "error");
        }
    });

    document.getElementById('search-inventory').addEventListener('input', (e) => {
        applyInventoryFilters();
    });

    document.getElementById('search-pos-catalog').addEventListener('input', (e) => {
        const query = e.target.value.toLowerCase();
        const filtered = state.products.filter(p => 
            p.id.toLowerCase().includes(query) || 
            p.name.toLowerCase().includes(query) ||
            p.categoryName.toLowerCase().includes(query)
        );
        renderPOSCatalog(filtered);
    });

    // POS Cart submit checkout
    document.getElementById('btn-pos-checkout').addEventListener('click', triggerPOSCheckout);

    // Modal launchers
    document.getElementById('btn-add-product-modal').addEventListener('click', openAddProductModal);
    document.getElementById('btn-manage-categories-modal').addEventListener('click', openManageCategoriesModal);
    document.getElementById('btn-new-po-modal').addEventListener('click', () => {
        document.getElementById('form-po').removeAttribute('data-edit-po-id');
        openNewPOModal();
    });
    document.getElementById('btn-add-supplier-modal').addEventListener('click', openAddSupplierModal);
    document.getElementById('btn-add-user-modal').addEventListener('click', openAddUserModal);

    // CSV Download Report bindings
    document.getElementById('btn-download-inv-csv').addEventListener('click', () => {
        window.location.href = db_api.reports.getExportURL('inventory');
    });
    document.getElementById('btn-download-sales-csv').addEventListener('click', () => {
        window.location.href = db_api.reports.getExportURL('sales');
    });
    document.getElementById('btn-download-po-csv').addEventListener('click', () => {
        window.location.href = db_api.reports.getExportURL('purchases');
    });

    // Active report print binding (FR9)
    document.getElementById('btn-print-active-report').addEventListener('click', () => {
        document.body.classList.add('printing-report');
        document.body.classList.remove('printing-receipt');
        window.print();
    });

    // Reset layout states on window load/print actions
    window.addEventListener('beforeprint', () => {
        if (!document.body.classList.contains('printing-receipt') && state.activeView === 'reports') {
            document.body.classList.add('printing-report');
        }
    });
    window.addEventListener('afterprint', () => {
        document.body.classList.remove('printing-receipt', 'printing-report');
    });

    // 14. Reports tab switcher listeners
    document.getElementById('btn-report-val-tab').addEventListener('click', () => loadReports('valuation'));
    document.getElementById('btn-report-sales-tab').addEventListener('click', () => loadReports('sales'));
    document.getElementById('btn-report-po-tab').addEventListener('click', () => loadReports('po'));
    
    document.getElementById('btn-run-report').addEventListener('click', () => {
        loadReports(state.currentReportTab);
    });

    // 15. Audit Log search filter
    document.getElementById('search-audit-log').addEventListener('input', (e) => {
        const query = e.target.value.toLowerCase();
        const filtered = state.auditLogs.filter(log => 
            (log.displayId || formatTransactionId(log.id)).toLowerCase().includes(query) ||
            formatProductCode(log.itemId).toLowerCase().includes(query) ||
            log.itemName.toLowerCase().includes(query) ||
            log.type.toLowerCase().includes(query) ||
            log.reason.toLowerCase().includes(query) ||
            (log.notes && log.notes.toLowerCase().includes(query))
        );
        renderAuditLogTable(filtered);
    });

    // 15b. Sales History search filter (debounced 300ms)
    let salesSearchTimeout = null;
    document.getElementById('search-sales-history').addEventListener('input', (e) => {
        const query = e.target.value;
        clearTimeout(salesSearchTimeout);
        salesSearchTimeout = setTimeout(() => {
            loadSalesHistory(query);
        }, 300);
    });

    initSalesFilters();

    // 16. Receipt print trigger
    document.getElementById('btn-print-receipt').addEventListener('click', () => {
        window.print();
    });

    // 17. Users list search filter
    document.getElementById('search-users').addEventListener('input', (e) => {
        const query = e.target.value.toLowerCase();
        const filtered = state.usersList.filter(u => 
            u.username.toLowerCase().includes(query) ||
            u.fullName.toLowerCase().includes(query) ||
            u.email.toLowerCase().includes(query) ||
            (u.phone && u.phone.toLowerCase().includes(query)) ||
            u.role.toLowerCase().includes(query) ||
            (u.supplierName && u.supplierName.toLowerCase().includes(query))
        );
        renderUsersTable(filtered);
    });

    // 19. Suppliers list search filter (FR8)
    document.getElementById('search-suppliers').addEventListener('input', (e) => {
        const query = e.target.value.toLowerCase();
        const filtered = state.suppliers.filter(s => 
            s.id.toLowerCase().includes(query) ||
            s.name.toLowerCase().includes(query) ||
            (s.contact && s.contact.toLowerCase().includes(query)) ||
            (s.phone && s.phone.toLowerCase().includes(query)) ||
            (s.email && s.email.toLowerCase().includes(query)) ||
            (s.address && s.address.toLowerCase().includes(query)) ||
            (s.category && s.category.toLowerCase().includes(query))
        );
        renderSuppliersTable(filtered);
    });

    // 20. Purchase Orders list search filter
    document.getElementById('search-pos').addEventListener('input', (e) => {
        renderPOTable();
    });

    // 21. Supplier Activity History Search & Filter
    const btnViewAllAct = document.getElementById('btn-supplier-view-all-activity');
    if (btnViewAllAct) {
        btnViewAllAct.addEventListener('click', async () => {
            const modal = document.getElementById('modal-supplier-activity-history');
            if (modal) {
                modal.style.display = 'flex';
                const timeline = document.getElementById('modal-supplier-activity-timeline');
                if (timeline) {
                    timeline.innerHTML = '<p style="text-align:center; padding:20px; color:var(--text-secondary);">Loading full activity history...</p>';
                    try {
                        state.supplierActivities = await db_api.reports.listActivities(0); // Fetch all
                        filterAndRenderSupplierActivities();
                    } catch (e) {
                        timeline.innerHTML = '<p style="text-align:center; padding:20px; color:var(--text-secondary);">Failed to load activities.</p>';
                    }
                }
            }
        });
    }

    const searchActInput = document.getElementById('search-supplier-activities');
    if (searchActInput) {
        searchActInput.addEventListener('input', () => {
            filterAndRenderSupplierActivities();
        });
    }

    const filterActType = document.getElementById('filter-supplier-activity-type');
    if (filterActType) {
        filterActType.addEventListener('change', () => {
            filterAndRenderSupplierActivities();
        });
    }

    // 18. Theme Appearance Toggler click event
    document.getElementById('theme-toggle-btn').addEventListener('click', () => {
        const isLight = document.body.classList.contains('light-theme');
        const icon = document.getElementById('theme-toggle-icon');
        const text = document.getElementById('theme-toggle-text');
        
        if (isLight) {
            document.body.classList.remove('light-theme');
            if (icon) icon.textContent = '☀️';
            if (text) text.textContent = 'Light';
            localStorage.setItem('cims-theme', 'dark');
            showToast("Switched to dark theme", "success");
        } else {
            document.body.classList.add('light-theme');
            if (icon) icon.textContent = '🌙';
            if (text) text.textContent = 'Dark';
            localStorage.setItem('cims-theme', 'light');
            showToast("Switched to light theme", "success");
        }
    });
}

// === UTILITY HELPERS ===

function escapeHTML(str) {
    if (!str) return '';
    return str.replace(/[&<>'"]/g, 
        tag => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[tag] || tag)
    );
}

function escapeQuote(str) {
    if (!str) return '';
    return str.replace(/'/g, "\\'").replace(/"/g, '&quot;');
}

const activityIcons = {
    po_accepted: '📦',
    po_rejected: '❌',
    delivery_status_updated: '🚚',
    invoice_uploaded: '📄',
    invoice_approved: '✅',
    payment_received: '💰',
    po_completed: '🎉',
    profile_updated: '👤'
};

function formatRelativeTime(dateTimeStr) {
    if (!dateTimeStr) return '';
    const date = new Date(dateTimeStr.replace(' ', 'T'));
    const now = new Date();
    const diffMs = now - date;
    const diffSec = Math.floor(diffMs / 1000);
    const diffMin = Math.floor(diffSec / 60);
    const diffHr = Math.floor(diffMin / 60);
    const diffDays = Math.floor(diffHr / 24);

    if (diffSec < 60) return 'Just now';
    if (diffMin < 60) return `${diffMin} ${diffMin === 1 ? 'minute' : 'minutes'} ago`;
    if (diffHr < 24) return `${diffHr} ${diffHr === 1 ? 'hour' : 'hours'} ago`;
    if (diffDays === 1) return 'Yesterday';
    if (diffDays < 7) return `${diffDays} days ago`;
    if (diffDays < 30) {
        const weeks = Math.floor(diffDays / 7);
        return `${weeks} ${weeks === 1 ? 'week' : 'weeks'} ago`;
    }
    return date.toLocaleDateString();
}

function groupActivitiesByDate(activities) {
    const today = [];
    const yesterday = [];
    const lastWeek = [];
    const older = [];

    const now = new Date();
    now.setHours(0, 0, 0, 0);

    const oneDayMs = 24 * 60 * 60 * 1000;
    const yesterdayDate = new Date(now.getTime() - oneDayMs);
    const oneWeekAgo = new Date(now.getTime() - 7 * oneDayMs);

    activities.forEach(act => {
        const actDate = new Date(act.timestamp.replace(' ', 'T'));
        const actDateZero = new Date(actDate.getTime());
        actDateZero.setHours(0, 0, 0, 0);

        const diffTime = now.getTime() - actDateZero.getTime();
        
        if (diffTime === 0) {
            today.push(act);
        } else if (diffTime === oneDayMs) {
            yesterday.push(act);
        } else if (diffTime <= 7 * oneDayMs) {
            lastWeek.push(act);
        } else {
            older.push(act);
        }
    });

    return { today, yesterday, lastWeek, older };
}

function renderActivityTimeline(activities, container) {
    container.innerHTML = '';
    if (activities.length === 0) {
        container.innerHTML = `
            <div style="text-align:center; padding:32px; color:var(--text-secondary);">
                <span style="font-size:32px; display:block; margin-bottom:8px;">📋</span>
                <strong>No recent activity available.</strong><br>
                <span style="font-size:12px;">Your recent procurement activities will appear here.</span>
            </div>
        `;
        return;
    }

    const groups = groupActivitiesByDate(activities);
    const groupTitles = {
        today: 'Today',
        yesterday: 'Yesterday',
        lastWeek: 'Last Week',
        older: 'Older'
    };

    Object.keys(groups).forEach(key => {
        const list = groups[key];
        if (list.length > 0) {
            let groupHtml = `
                <div class="timeline-date-group">
                    <div class="timeline-date-header">${groupTitles[key]}</div>
                    <div class="timeline-items">
            `;
            
            list.forEach(act => {
                const icon = activityIcons[act.type] || '🔔';
                const timeString = new Date(act.timestamp.replace(' ', 'T')).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
                const relativeStr = formatRelativeTime(act.timestamp);
                
                let descHtml = escapeHTML(act.description);
                if (act.poId) {
                    descHtml = descHtml.replace(act.poId, `<strong style="font-family:monospace; color:var(--primary);">${act.poId}</strong>`);
                }

                groupHtml += `
                    <div class="timeline-item">
                        <div class="timeline-item-bullet"></div>
                        <div class="timeline-item-icon">${icon}</div>
                        <div class="timeline-item-content">
                            <div class="timeline-item-desc">${descHtml}</div>
                            <div class="timeline-item-meta">${relativeStr} • ${timeString}</div>
                        </div>
                    </div>
                `;
            });

            groupHtml += `
                    </div>
                </div>
            `;
            container.innerHTML += groupHtml;
        }
    });
}

function filterAndRenderSupplierActivities() {
    const query = (document.getElementById('search-supplier-activities').value || '').toLowerCase().trim();
    const type = document.getElementById('filter-supplier-activity-type').value || '';
    const timeline = document.getElementById('modal-supplier-activity-timeline');
    
    if (!timeline || !state.supplierActivities) return;
    
    let filtered = state.supplierActivities;
    if (type) {
        filtered = filtered.filter(act => act.type === type);
    }
    if (query) {
        filtered = filtered.filter(act => 
            act.description.toLowerCase().includes(query) ||
            act.timestamp.toLowerCase().includes(query) ||
            (act.poId && act.poId.toLowerCase().includes(query))
        );
    }
    
    renderActivityTimeline(filtered, timeline);
}

function validatePasswordStrength(password) {
    if (password.length < 8) {
        return "Password must be at least 8 characters long.";
    }
    if (!/[A-Z]/.test(password)) {
        return "Password must contain at least one uppercase letter.";
    }
    if (!/[a-z]/.test(password)) {
        return "Password must contain at least one lowercase letter.";
    }
    if (!/[0-9]/.test(password)) {
        return "Password must contain at least one number.";
    }
    if (!/[!@#$%^&*(),.?":{}|<>]/.test(password)) {
        return "Password must contain at least one special character.";
    }
    return true;
}

function validateEmailFormat(email) {
    const re = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
    return re.test(email);
}

// Init App on Page Load
window.addEventListener('DOMContentLoaded', async () => {
    // Initialize Theme from localStorage
    const savedTheme = localStorage.getItem('cims-theme') || 'dark';
    if (savedTheme === 'light') {
        document.body.classList.add('light-theme');
        const icon = document.getElementById('theme-toggle-icon');
        const text = document.getElementById('theme-toggle-text');
        if (icon) icon.textContent = '🌙';
        if (text) text.textContent = 'Dark';
    }
    
    initEventHandlers();
    
    // Check if session cookie exists
    try {
        const res = await db_api.auth.checkSession();
        if (res.loggedIn) {
            state.currentUser = res.user;
            showAppScreen();
        } else {
            showLoginScreen();
        }
    } catch (e) {
        showLoginScreen();
    }
});
