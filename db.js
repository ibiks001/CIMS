/**
 * CIMS API Client Adapter (db.js)
 * Wraps asynchronous fetch requests to the PHP REST API endpoints.
 */

const API_BASE = './api';

// Initialize unique tab session token in sessionStorage if not exists (allows isolated tabs logins)
let currentToken = sessionStorage.getItem('cims-session-token');
let sessionInitializedPromise = null;

function initializeSessionToken() {
    if (sessionInitializedPromise) return sessionInitializedPromise;
    
    sessionInitializedPromise = new Promise(async (resolve) => {
        if (currentToken) {
            // Check if another tab is actively using this token (duplicate tab check)
            const isTokenActive = await checkTokenConflict(currentToken);
            if (isTokenActive) {
                currentToken = null;
            }
        }
        
        if (!currentToken || currentToken.includes('_') || !/^[A-Za-z0-9,-]+$/.test(currentToken)) {
            currentToken = 'SESS-' + Math.random().toString(36).substring(2, 11) + '-' + Date.now();
            sessionStorage.setItem('cims-session-token', currentToken);
        }
        
        // Set up BroadcastChannel to reply to other tabs checking for token conflict
        setupTokenDefender(currentToken);
        resolve(currentToken);
    });
    
    return sessionInitializedPromise;
}

function checkTokenConflict(token) {
    return new Promise((resolve) => {
        const channel = new BroadcastChannel('cims-session-isolation');
        let conflictDetected = false;
        
        channel.onmessage = (e) => {
            if (e.data && e.data.type === 'token-claim' && e.data.token === token) {
                conflictDetected = true;
                resolve(true);
                channel.close();
            }
        };
        
        // Broadcast query
        channel.postMessage({ type: 'token-query', token: token });
        
        // Wait 50ms for responses
        setTimeout(() => {
            if (!conflictDetected) {
                resolve(false);
                channel.close();
            }
        }, 50);
    });
}

function setupTokenDefender(token) {
    const channel = new BroadcastChannel('cims-session-isolation');
    channel.onmessage = (e) => {
        if (e.data && e.data.type === 'token-query' && e.data.token === token) {
            // Reply that we are actively using this token
            channel.postMessage({ type: 'token-claim', token: token });
        }
    };
}

// Start initialization immediately
initializeSessionToken();

async function request(endpoint, options = {}) {
    const token = await initializeSessionToken();
    
    // Default headers
    const headers = {
        'X-Requested-With': 'XMLHttpRequest',
        'X-Session-Token': token,
        ...options.headers
    };

    // If payload is object, convert to JSON and set Content-Type
    let body = options.body;
    if (body && typeof body === 'object' && !(body instanceof FormData)) {
        body = JSON.stringify(body);
        headers['Content-Type'] = 'application/json';
    }

    try {
        const response = await fetch(`${API_BASE}/${endpoint}`, {
            ...options,
            headers,
            body
        });

        const contentType = response.headers.get('content-type');
        
        // If CSV download, handle differently or let browser process it
        if (contentType && contentType.includes('text/csv')) {
            return response;
        }

        let data = {};
        if (contentType && contentType.includes('application/json')) {
            data = await response.json();
        } else {
            const text = await response.text();
            data = { message: text };
        }

        if (!response.ok) {
            throw new Error(data.error || `HTTP error! Status: ${response.status}`);
        }

        return data;
    } catch (error) {
        console.error(`API Request failed [${endpoint}]:`, error);
        throw error;
    }
}

const db_api = {
    // === Authentication & Profile ===
    auth: {
        async login(username, password) {
            return request('auth.php?action=login', {
                method: 'POST',
                body: { username, password }
            });
        },
        async logout() {
            return request('auth.php?action=logout');
        },
        async checkSession() {
            return request('auth.php?action=session');
        },
        async changePassword(currentPassword, newPassword) {
            return request('auth.php?action=change_password', {
                method: 'POST',
                body: { currentPassword, newPassword }
            });
        },
        async forgotPassword(email) {
            return request('auth.php?action=forgot_password', {
                method: 'POST',
                body: { email }
            });
        },
        async resetPassword(email, token, newPassword) {
            return request('auth.php?action=reset_password', {
                method: 'POST',
                body: { email, token, newPassword }
            });
        }
    },

    // === User Management ===
    users: {
        async list() {
            return request('users.php?action=list');
        },
        async create(data) {
            return request('users.php?action=create', {
                method: 'POST',
                body: data
            });
        },
        async update(data) {
            return request('users.php?action=update', {
                method: 'POST',
                body: data
            });
        },
        async updateProfile(data) {
            return request('users.php?action=update_profile', {
                method: 'POST',
                body: data
            });
        },
        async toggleActive(id, active) {
            return request('users.php?action=toggle_active', {
                method: 'POST',
                body: { id, active }
            });
        }
    },

    // === Inventory & Categories ===
    inventory: {
        async listCategories() {
            return request('inventory.php?action=list_categories');
        },
        async createCategory(name, description) {
            return request('inventory.php?action=create_category', {
                method: 'POST',
                body: { name, description }
            });
        },
        async updateCategory(id, name, description) {
            return request('inventory.php?action=update_category', {
                method: 'POST',
                body: { id, name, description }
            });
        },
        async deleteCategory(id) {
            return request('inventory.php?action=delete_category', {
                method: 'POST',
                body: { id }
            });
        },
        async listProducts() {
            return request('inventory.php?action=list_products');
        },
        async createProduct(data) {
            return request('inventory.php?action=create_product', {
                method: 'POST',
                body: data
            });
        },
        async updateProduct(data) {
            return request('inventory.php?action=update_product', {
                method: 'POST',
                body: data
            });
        },
        async adjustStock(id, quantity, reason, notes = '') {
            return request('inventory.php?action=adjust_stock', {
                method: 'POST',
                body: { id, quantity, reason, notes }
            });
        },
        async deleteProduct(id) {
            return request('inventory.php?action=delete_product', {
                method: 'POST',
                body: { id }
            });
        },
        async getLowStockAlerts() {
            return request('inventory.php?action=low_stock_alerts');
        },
        async getTransactionsLog() {
            return request('inventory.php?action=transactions_log');
        }
    },

    // === Suppliers ===
    suppliers: {
        async list() {
            return request('suppliers.php?action=list');
        },
        async create(data) {
            return request('suppliers.php?action=create', {
                method: 'POST',
                body: data
            });
        },
        async update(data) {
            return request('suppliers.php?action=update', {
                method: 'POST',
                body: data
            });
        },
        async delete(id) {
            return request('suppliers.php?action=delete', {
                method: 'POST',
                body: { id }
            });
        }
    },

    // === Purchase Orders ===
    purchaseOrders: {
        async list() {
            return request('purchase_orders.php?action=list');
        },
        async getDetails(id) {
            return request(`purchase_orders.php?action=get_details&id=${id}`);
        },
        async create(supplierId, expectedDeliveryDate, items, officerMessage = '') {
            return request('purchase_orders.php?action=create', {
                method: 'POST',
                body: { supplierId, expectedDeliveryDate, items, officerMessage }
            });
        },
        async update(id, supplierId, expectedDeliveryDate, items, officerMessage = '') {
            return request('purchase_orders.php?action=update', {
                method: 'POST',
                body: { id, supplierId, expectedDeliveryDate, items, officerMessage }
            });
        },
        async cancel(id) {
            return request('purchase_orders.php?action=cancel', {
                method: 'POST',
                body: { id }
            });
        },
        async respond(id, status, rejectionReason = '', expectedDeliveryDate = '') {
            return request('purchase_orders.php?action=respond', {
                method: 'POST',
                body: { id, status, rejectionReason, expectedDeliveryDate }
            });
        },
        async updateStatus(id, status) {
            return request('purchase_orders.php?action=update_status', {
                method: 'POST',
                body: { id, status }
            });
        },
        async submitInvoice(id, invoiceDetails) {
            return request('purchase_orders.php?action=submit_invoice', {
                method: 'POST',
                body: { id, invoiceDetails }
            });
        },
        async verifyAndComplete(id, type, approve = 1) {
            return request('purchase_orders.php?action=verify_and_complete', {
                method: 'POST',
                body: { id, type, approve }
            });
        },
        async submitPayment(id, paymentDetails, receiptFileObj = null) {
            if (receiptFileObj) {
                const formData = new FormData();
                formData.append('id', id);
                formData.append('paymentDetails', paymentDetails);
                formData.append('receipt', receiptFileObj);
                return request('purchase_orders.php?action=submit_payment', {
                    method: 'POST',
                    body: formData
                });
            }
            return request('purchase_orders.php?action=submit_payment', {
                method: 'POST',
                body: { id, paymentDetails }
            });
        }
    },

    // === Sales POS ===
    sales: {
        async list(search = '', filterOptions = {}) {
            let url = `sales.php?action=list&search=${encodeURIComponent(search)}`;
            if (filterOptions.filterType) {
                url += `&filterType=${encodeURIComponent(filterOptions.filterType)}`;
                if (filterOptions.startDate) url += `&startDate=${encodeURIComponent(filterOptions.startDate)}`;
                if (filterOptions.endDate) url += `&endDate=${encodeURIComponent(filterOptions.endDate)}`;
                if (filterOptions.filterTxnId) url += `&filterTxnId=${encodeURIComponent(filterOptions.filterTxnId)}`;
                if (filterOptions.filterStaffId) url += `&filterStaffId=${encodeURIComponent(filterOptions.filterStaffId)}`;
                if (filterOptions.minAmount) url += `&minAmount=${encodeURIComponent(filterOptions.minAmount)}`;
                if (filterOptions.maxAmount) url += `&maxAmount=${encodeURIComponent(filterOptions.maxAmount)}`;
            }
            return request(url);
        },
        async listStaff() {
            return request('sales.php?action=list_staff');
        },
        async getDetails(id) {
            return request(`sales.php?action=get_details&id=${id}`);
        },
        async checkout(items) {
            return request('sales.php?action=checkout', {
                method: 'POST',
                body: { items }
            });
        }
    },

    // === Reports & Analytics ===
    reports: {
        async getDashboardStats() {
            return request('reports.php?action=dashboard_stats');
        },
        async getInventoryReport() {
            return request('reports.php?action=inventory_report');
        },
        async getSalesReport(startDate, endDate) {
            return request(`reports.php?action=sales_report&startDate=${startDate}&endDate=${endDate}`);
        },
        async getPurchasesReport(startDate, endDate) {
            return request(`reports.php?action=purchases_report&startDate=${startDate}&endDate=${endDate}`);
        },
        async listActivities(limit = 10) {
            return request(`reports.php?action=list_activities&limit=${limit}`);
        },
        getExportURL(type) {
            return `${API_BASE}/reports.php?action=export_csv&type=${type}&session_token=${sessionStorage.getItem('cims-session-token') || ''}`;
        }
    }
};

window.db_api = db_api;
