const route = reg('nav { login, catalog, orders }');
const shop = reg('auth { shopId, userId, role, sessionId, bsToday, status }');
const telemetry = reg('shopStat { totalSkus, orderCount }');

export default function App() {
  return (
    <div id="ecom-root" className="min-h-screen w-full p-4 flex-col gap-3">
      <header rx={route} notPage="login" className="glass p-3 rounded-xl border flex justify-between items-center">
        <span className="font-bold text-white">Danphe Mart · Pure-SISO Commerce</span>
        <div className="flex gap-2">
          <button tx={route} val="catalog" className="btn px-3 py-1 rounded"><span>Catalog</span></button>
          <button tx={route} val="orders" className="btn px-3 py-1 rounded"><span>Orders</span></button>
          <button tx={route} val="login" className="btn px-3 py-1 rounded"><span>Sign Out</span></button>
        </div>
      </header>

      <div rx={route} page="login" className="glass p-5 rounded-2xl border max-w-md flex-col gap-3">
        <span className="text-lg font-black text-white">Storefront Sign In</span>
        <schema-form id="ecom-login" rx={shop.status} nextReg={route} next="1" label="Sign In" action="post:/auth/login" fields="tenant:text:Store Code:shop1,username:text:Username:alice,password:password:Password" submit="Sign In" />
      </div>

      <div rx={route} page="catalog" className="flex-col gap-3">
        <div className="grid grid-cols-2 gap-3">
          <kpi title="Active SKUs" rx={telemetry.totalSkus} stateKey="skuCount" value="0" />
          <kpi title="Open Orders" rx={telemetry.orderCount} stateKey="orderCount" value="0" />
        </div>
        <div can="catalog:write" className="glass p-3 rounded-xl border flex-col gap-2">
          <span className="font-bold text-white">Add Product</span>
          <schema-form entity="products" target="add" fields="sku:text:SKU,title:text:Product Name,price:number:Price NPR,stock:number:Stock" submit="Save SKU" />
        </div>
        <data-table entity="products" editable="1" columns="id:ID,sku:SKU,title:Product,price:Price,stock:Stock:left:1" />
      </div>

      <div rx={route} page="orders" className="flex-col gap-3">
        <div className="glass p-3 rounded-xl border flex-col gap-2">
          <span className="font-bold text-white">Place Order</span>
          <schema-form entity="orders" target="add" fields="sku:text:SKU,qty:number:Quantity,customer:text:Customer" submit="Create Order" />
        </div>
        <data-table entity="orders" editable="1" columns="id:ID,sku:SKU,qty:Qty,customer:Customer:left:1" />
      </div>
    </div>
  );
}
