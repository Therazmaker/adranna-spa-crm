'use client';

import React, { useState, useEffect, useMemo } from 'react';
import Link from 'next/link';
import { dbService } from '@/lib/dbService';
import { InventoryProduct, ProductSale } from '@/types/database';

const PRESENTATION_PRESETS = ['15 ml', '30 ml', '50 ml', '100 ml', '250 ml', '30 g', '50 g', '100 g', 'Unidad', 'Kit'];
const CATEGORY_PRESETS = ['Podología / Antimicóticos', 'Cremas & Hidratación', 'Aceites & Aromaterapia', 'Cuidado en Casa', 'General'];

function formatDate(ymd: string): string {
  if (!ymd) return '—';
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('es-PE', { weekday: 'short', day: 'numeric', month: 'short' });
}

const money = (n: number) => `S/ ${n.toFixed(2)}`;

export default function InventarioPage() {
  const [activeTab, setActiveTab] = useState<'productos' | 'ventas'>('productos');

  // --- Estado: Productos ---
  const [products, setProducts] = useState<InventoryProduct[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('all');

  // Modal state
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<InventoryProduct | null>(null);
  const [name, setName] = useState('');
  const [presentation, setPresentation] = useState('30 ml');
  const [price, setPrice] = useState<number>(35);
  const [stock, setStock] = useState<string>('10');
  const [category, setCategory] = useState('Podología / Antimicóticos');
  const [isSaving, setIsSaving] = useState(false);

  // --- Estado: Ventas ---
  const [sales, setSales] = useState<ProductSale[]>([]);
  const [salesLoading, setSalesLoading] = useState(false);
  const [salesLoaded, setSalesLoaded] = useState(false);
  const [salesView, setSalesView] = useState<'ventas' | 'productos'>('ventas');
  const [salesSearch, setSalesSearch] = useState('');

  useEffect(() => {
    dbService.getInventory().then((data) => {
      setProducts(data);
      setIsLoading(false);
    });
  }, []);

  useEffect(() => {
    if (activeTab === 'ventas' && !salesLoaded && !salesLoading) {
      setSalesLoading(true);
      dbService.getProductSales().then((data) => {
        setSales(data);
        setSalesLoading(false);
        setSalesLoaded(true);
      });
    }
  }, [activeTab, salesLoaded, salesLoading]);

  const openCreate = () => {
    setEditingProduct(null);
    setName('');
    setPresentation('30 ml');
    setPrice(35);
    setStock('10');
    setCategory('Podología / Antimicóticos');
    setIsModalOpen(true);
  };

  const openEdit = (prod: InventoryProduct) => {
    setEditingProduct(prod);
    setName(prod.name);
    setPresentation(prod.presentation);
    setPrice(prod.price);
    setStock(prod.stock !== undefined ? String(prod.stock) : '');
    setCategory(prod.category || 'General');
    setIsModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || isSaving) return;
    setIsSaving(true);

    const parsedStock = stock.trim() !== '' ? Number(stock) : undefined;
    const payload = {
      name: name.trim(),
      presentation: presentation.trim() || 'Unidad',
      price: Number(price) || 0,
      stock: parsedStock,
      category: category.trim() || 'General',
    };

    if (editingProduct) {
      const updated = await dbService.updateInventoryProduct(editingProduct.id, payload);
      if (updated) {
        setProducts((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
      }
    } else {
      const created = await dbService.createInventoryProduct(payload);
      setProducts((prev) => [created, ...prev]);
    }

    setIsSaving(false);
    setIsModalOpen(false);
    setEditingProduct(null);
  };

  const handleDelete = async (prod: InventoryProduct) => {
    if (!confirm(`¿Eliminar "${prod.name} (${prod.presentation})" del inventario?`)) return;
    await dbService.deleteInventoryProduct(prod.id);
    setProducts((prev) => prev.filter((p) => p.id !== prod.id));
  };

  const categories = ['all', ...Array.from(new Set(products.map((p) => p.category || 'General')))];

  const filtered = products.filter((p) => {
    const q = searchQuery.toLowerCase();
    const matchSearch =
      p.name.toLowerCase().includes(q) ||
      p.presentation.toLowerCase().includes(q) ||
      (p.category || '').toLowerCase().includes(q);
    const matchCat = selectedCategory === 'all' || (p.category || 'General') === selectedCategory;
    return matchSearch && matchCat;
  });

  // --- Ventas: filtrado y agrupado ---
  const q = salesSearch.trim().toLowerCase();
  const visibleSales = q
    ? sales.filter((s) =>
        [s.clientName, s.productName, s.presentation, s.professionalName].some((v) =>
          v.toLowerCase().includes(q)
        )
      )
    : sales;

  const totalSales = visibleSales.reduce((s, l) => s + l.subtotal, 0);
  const totalUnits = visibleSales.reduce((s, l) => s + l.quantity, 0);

  const salesByDate = useMemo(() => {
    const groups: { date: string; lines: ProductSale[] }[] = [];
    const sorted = [...visibleSales].sort((a, b) => (b.date + (b.createdAt || '')).localeCompare(a.date + (a.createdAt || '')));
    for (const l of sorted) {
      const g = groups[groups.length - 1];
      if (g && g.date === l.date) g.lines.push(l);
      else groups.push({ date: l.date, lines: [l] });
    }
    return groups;
  }, [visibleSales]);

  const salesByProduct = useMemo(() => {
    const map = new Map<string, { name: string; presentation: string; quantity: number; total: number; buyers: Set<string> }>();
    for (const l of visibleSales) {
      const k = `${l.productName}|${l.presentation}`;
      const cur = map.get(k) || { name: l.productName, presentation: l.presentation, quantity: 0, total: 0, buyers: new Set<string>() };
      cur.quantity += l.quantity;
      cur.total += l.subtotal;
      cur.buyers.add(l.clientName);
      map.set(k, cur);
    }
    return Array.from(map.values()).sort((a, b) => b.total - a.total);
  }, [visibleSales]);

  return (
    <div className="flex flex-col w-full pb-8 space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between pt-2">
        <div>
          <h1 className="font-serif text-2xl font-bold text-primary tracking-tight">
            Productos
          </h1>
          <p className="text-xs text-on-surface-variant mt-0.5">
            {activeTab === 'productos'
              ? `${products.length} producto${products.length !== 1 ? 's' : ''} en inventario`
              : `${sales.length} venta${sales.length !== 1 ? 's' : ''} registradas`}
          </p>
        </div>

        {activeTab === 'productos' && (
          <button
            onClick={openCreate}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-primary text-white shadow-sm hover:bg-primary-container active:scale-95 transition-all text-xs font-bold"
          >
            <span className="material-symbols-outlined text-[18px]">inventory_2</span>
            <span>+ Nuevo Producto</span>
          </button>
        )}
      </div>

      {/* Pestañas */}
      <div className="grid grid-cols-2 gap-1 p-1 rounded-2xl bg-surface-container">
        {(['productos', 'ventas'] as const).map((tab) => (
          <button
            key={tab}
            onClick={() => setActiveTab(tab)}
            className={`py-2 rounded-xl text-xs font-bold transition-colors capitalize ${
              activeTab === tab
                ? 'bg-surface-container-lowest text-primary shadow-xs'
                : 'text-on-surface-variant hover:text-on-surface'
            }`}
          >
            {tab === 'productos' ? 'Inventario' : 'Historial de Ventas'}
          </button>
        ))}
      </div>

      {/* ══════════════════════════════════════════
          TAB: INVENTARIO DE PRODUCTOS
      ══════════════════════════════════════════ */}
      {activeTab === 'productos' && (
        <>
          {/* Buscador */}
          <div className="relative">
            <span className="material-symbols-outlined absolute left-3.5 top-1/2 -translate-y-1/2 text-[20px] text-outline">
              search
            </span>
            <input
              type="text"
              placeholder="Buscar producto por nombre, medida (ml, g) o categoría..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-10 pr-10 py-3 rounded-2xl bg-surface-container-lowest border border-surface-container-high text-xs font-semibold text-on-surface placeholder:text-outline focus:outline-none focus:ring-2 focus:ring-primary shadow-xs"
            />
            {searchQuery && (
              <button
                onClick={() => setSearchQuery('')}
                className="absolute right-3.5 top-1/2 -translate-y-1/2 text-outline hover:text-primary"
              >
                <span className="material-symbols-outlined text-[18px]">clear</span>
              </button>
            )}
          </div>

          {/* Filtro por categoría */}
          {categories.length > 1 && (
            <div className="flex items-center gap-2 overflow-x-auto pb-1 -mx-gutter-mobile px-gutter-mobile">
              {categories.map((cat) => (
                <button
                  key={cat}
                  onClick={() => setSelectedCategory(cat)}
                  className={`px-3 py-1.5 rounded-full text-xs font-bold whitespace-nowrap transition-all border ${
                    selectedCategory === cat
                      ? 'bg-primary text-white border-primary shadow-xs'
                      : 'bg-surface-container-lowest text-on-surface-variant border-surface-container-high hover:bg-surface-container'
                  }`}
                >
                  {cat === 'all' ? 'Todos' : cat}
                </button>
              ))}
            </div>
          )}

          {/* Lista de Productos */}
          {isLoading ? (
            <div className="py-12 flex flex-col items-center gap-2 text-on-surface-variant">
              <span className="material-symbols-outlined text-3xl animate-spin text-primary">sync</span>
              <span className="text-xs font-medium">Cargando inventario...</span>
            </div>
          ) : filtered.length === 0 ? (
            <div className="py-14 flex flex-col items-center gap-3 bg-surface-container-lowest rounded-3xl p-8 border border-dashed border-surface-container-high text-center">
              <span className="material-symbols-outlined text-5xl text-outline">inventory_2</span>
              <div>
                <span className="text-sm font-bold text-on-surface block">
                  {products.length === 0 ? 'Tu inventario está vacío' : 'Sin resultados para tu búsqueda'}
                </span>
                <span className="text-xs text-on-surface-variant block mt-1 max-w-sm">
                  Registra tus lociones, cremas, aceites o kits con su presentación (ej. 30 ml, 100 g) y precio para agregarlos al finalizar cada sesión.
                </span>
              </div>
              {products.length === 0 && (
                <button
                  onClick={openCreate}
                  className="mt-1 px-4 py-2.5 rounded-xl bg-primary text-white text-xs font-bold shadow-sm hover:bg-primary-container transition-all"
                >
                  + Registrar Primer Producto
                </button>
              )}
            </div>
          ) : (
            <div className="rounded-2xl border border-surface-container-high overflow-hidden">
              {/* Cabecera — solo en sm+ */}
              <div className="hidden sm:grid sm:grid-cols-[1fr_6rem_6rem_4rem] gap-3 px-4 py-2 bg-surface-container text-[10px] uppercase tracking-wider font-bold text-outline border-b border-surface-container-high">
                <span>Producto</span>
                <span className="text-right">Precio</span>
                <span className="text-right">Stock</span>
                <span />
              </div>

              {filtered.map((prod, idx) => {
                const lowStock = prod.stock !== undefined && prod.stock <= 3;
                const stockChip = prod.stock !== undefined ? (
                  <span
                    className={`px-2 py-0.5 rounded-full text-[11px] font-bold border ${
                      lowStock
                        ? 'bg-error-container/40 text-error border-error/30'
                        : 'bg-surface-container-low text-on-surface-variant border-surface-container-high'
                    }`}
                  >
                    {prod.stock} unid.
                  </span>
                ) : null;

                return (
                  <div
                    key={prod.id}
                    className={`flex items-center gap-2 px-4 py-3 ${
                      idx !== filtered.length - 1 ? 'border-b border-surface-container-high/70' : ''
                    } hover:bg-surface-container/40 transition-colors`}
                  >
                    {/* Nombre + meta + stock (en mobile stock va aquí) */}
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-serif text-sm font-bold text-on-surface">{prod.name}</span>
                        <span className="px-1.5 py-0.5 rounded-md bg-secondary-container/50 text-secondary text-[10px] font-bold">
                          {prod.presentation}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                        {prod.category && (
                          <span className="text-[10px] text-outline">{prod.category}</span>
                        )}
                        {/* Stock inline — solo en móvil */}
                        {stockChip && <span className="sm:hidden">{stockChip}</span>}
                      </div>
                    </div>

                    {/* Precio */}
                    <span className="font-serif text-sm font-bold text-primary sm:w-24 text-right shrink-0">
                      S/ {prod.price.toFixed(2)}
                    </span>

                    {/* Stock columna — solo en sm+ */}
                    <span className="hidden sm:flex sm:w-24 justify-end shrink-0">
                      {stockChip ?? <span className="text-[11px] text-outline">—</span>}
                    </span>

                    {/* Acciones */}
                    <div className="flex items-center gap-0.5 sm:w-16 justify-end shrink-0">
                      <button
                        onClick={() => openEdit(prod)}
                        aria-label="Editar producto"
                        className="w-8 h-8 flex items-center justify-center rounded-full hover:bg-primary-container/20 text-primary transition-colors"
                      >
                        <span className="material-symbols-outlined text-[18px]">edit</span>
                      </button>
                      <button
                        onClick={() => handleDelete(prod)}
                        aria-label="Eliminar producto"
                        className="w-8 h-8 flex items-center justify-center rounded-full hover:bg-error-container/40 text-error transition-colors"
                      >
                        <span className="material-symbols-outlined text-[18px]">delete</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}

      {/* ══════════════════════════════════════════
          TAB: HISTORIAL DE VENTAS
      ══════════════════════════════════════════ */}
      {activeTab === 'ventas' && (
        <>
          {/* Resumen */}
          {!salesLoading && sales.length > 0 && (
            <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-4 flex items-center justify-between gap-4">
              <div>
                <p className="text-[10px] uppercase tracking-widest font-bold text-emerald-700">Total acumulado</p>
                <p className="font-serif text-2xl font-extrabold text-emerald-800">{money(sales.reduce((s, l) => s + l.subtotal, 0))}</p>
                <p className="text-xs text-emerald-700 mt-0.5">{sales.reduce((s, l) => s + l.quantity, 0)} unidades · {sales.length} ventas</p>
              </div>
              <span className="material-symbols-outlined text-4xl text-emerald-400">point_of_sale</span>
            </div>
          )}

          {/* Buscador + Vistas */}
          <div className="flex flex-col sm:flex-row gap-2">
            <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-surface-container">
              {(['ventas', 'productos'] as const).map((id) => (
                <button
                  key={id}
                  onClick={() => setSalesView(id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                    salesView === id ? 'bg-surface-container-lowest text-primary shadow-xs' : 'text-on-surface-variant'
                  }`}
                >
                  {id === 'ventas' ? 'Por fecha' : 'Por producto'}
                </button>
              ))}
            </div>
            <div className="relative flex-1 min-w-0">
              <span className="material-symbols-outlined absolute left-3 top-1/2 -translate-y-1/2 text-[18px] text-outline">search</span>
              <input
                type="search"
                value={salesSearch}
                onChange={(e) => setSalesSearch(e.target.value)}
                placeholder="Buscar cliente, producto o especialista…"
                className="w-full pl-9 pr-3 py-2 rounded-xl border border-surface-container-high bg-surface text-xs font-semibold focus:outline-none focus:border-primary"
              />
            </div>
          </div>

          {/* Contenido ventas */}
          {salesLoading ? (
            <div className="py-12 flex flex-col items-center gap-2 text-on-surface-variant">
              <span className="material-symbols-outlined text-3xl animate-spin text-primary">sync</span>
              <span className="text-xs font-medium">Cargando historial de ventas…</span>
            </div>
          ) : visibleSales.length === 0 ? (
            <div className="py-14 flex flex-col items-center gap-3 bg-surface-container-lowest rounded-3xl p-8 border border-dashed border-surface-container-high text-center">
              <span className="material-symbols-outlined text-5xl text-outline">shopping_bag</span>
              <div>
                <span className="text-sm font-bold text-on-surface block">
                  {sales.length === 0 ? 'No hay ventas registradas' : 'Sin resultados para la búsqueda'}
                </span>
                <span className="text-xs text-on-surface-variant block mt-1 max-w-sm">
                  Las ventas de productos se guardan automáticamente cuando finalizas una sesión que incluye productos.
                </span>
              </div>
            </div>
          ) : salesView === 'ventas' ? (
            <div className="space-y-4">
              {/* Resumen filtrado */}
              {q && (
                <p className="text-xs text-on-surface-variant font-semibold">
                  {totalUnits} unid. · {money(totalSales)} · {visibleSales.length} venta{visibleSales.length !== 1 ? 's' : ''}
                </p>
              )}
              {salesByDate.map((g) => (
                <div key={g.date} className="space-y-2">
                  <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-outline">
                    <span>{formatDate(g.date)}</span>
                    <span>{money(g.lines.reduce((s, l) => s + l.subtotal, 0))}</span>
                  </div>
                  {g.lines.map((l) => (
                    <div
                      key={l.id}
                      className="p-3 rounded-xl bg-surface-container-lowest border border-surface-container-high/70 flex items-start justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-on-surface">
                          {l.productName}
                          {l.presentation && (
                            <span className="font-semibold text-outline"> · {l.presentation}</span>
                          )}
                        </p>
                        <p className="text-xs text-on-surface-variant mt-0.5">
                          {l.clientId ? (
                            <Link href={`/pacientes/${l.clientId}`} className="font-semibold text-primary hover:underline">
                              {l.clientName}
                            </Link>
                          ) : (
                            <span className="font-semibold">{l.clientName || '—'}</span>
                          )}
                          {l.professionalName ? ` · atendió ${l.professionalName}` : ''}
                        </p>
                        <p className="text-[11px] text-outline mt-0.5">
                          {l.quantity} × {money(l.unitPrice)} · {l.paymentMethod}
                        </p>
                      </div>
                      <span className="shrink-0 text-sm font-extrabold text-emerald-800">{money(l.subtotal)}</span>
                    </div>
                  ))}
                </div>
              ))}
            </div>
          ) : (
            <div className="space-y-2">
              {salesByProduct.map((p) => (
                <div
                  key={`${p.name}|${p.presentation}`}
                  className="p-3 rounded-xl bg-surface-container-lowest border border-surface-container-high/70 flex items-start justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-on-surface">
                      {p.name}
                      {p.presentation && (
                        <span className="font-semibold text-outline"> · {p.presentation}</span>
                      )}
                    </p>
                    <p className="text-[11px] text-outline mt-0.5">
                      {p.quantity} unidad{p.quantity !== 1 ? 'es' : ''} · Compraron: {Array.from(p.buyers).join(', ')}
                    </p>
                  </div>
                  <span className="shrink-0 text-sm font-extrabold text-emerald-800">{money(p.total)}</span>
                </div>
              ))}
            </div>
          )}
        </>
      )}

      {/* Modal Agregar / Editar Producto */}
      {isModalOpen && (
        <div className="fixed inset-0 z-[90] bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-surface-container-lowest rounded-t-3xl sm:rounded-3xl w-full max-w-md p-5 pb-8 sm:pb-5 shadow-2xl border border-surface-container-high space-y-4 max-h-[88vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-2 border-b border-surface-container-high">
              <div className="flex items-center gap-2">
                <span className="w-8 h-8 rounded-full bg-primary-container text-white flex items-center justify-center">
                  <span className="material-symbols-outlined text-[18px]">inventory_2</span>
                </span>
                <h3 className="font-serif text-xl font-bold text-primary">
                  {editingProduct ? 'Editar Producto' : 'Nuevo Producto'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="w-8 h-8 rounded-full bg-surface-container-high flex items-center justify-center text-on-surface-variant hover:text-primary"
              >
                <span className="material-symbols-outlined text-[18px]">close</span>
              </button>
            </div>

            <form onSubmit={handleSave} className="space-y-3.5">
              <div>
                <label className="text-xs font-bold text-on-surface-variant block mb-1">
                  Nombre del Producto *
                </label>
                <input
                  type="text"
                  required
                  placeholder="Ej. Gotas Antimicóticas / Crema Urea 20%"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full bg-surface-container-low border border-surface-container-high rounded-xl p-3 text-xs font-semibold text-on-surface focus:outline-none focus:ring-2 focus:ring-primary"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-on-surface-variant block mb-1">
                  Presentación / Medida (ml, g, unidad) *
                </label>
                <input
                  type="text"
                  required
                  placeholder="Ej. 30 ml, 100 g, Frasco..."
                  value={presentation}
                  onChange={(e) => setPresentation(e.target.value)}
                  className="w-full bg-surface-container-low border border-surface-container-high rounded-xl p-3 text-xs font-semibold text-on-surface focus:outline-none focus:ring-2 focus:ring-primary"
                />
                <div className="flex flex-wrap gap-1.5 mt-1.5">
                  {PRESENTATION_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setPresentation(preset)}
                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold transition-colors border ${
                        presentation === preset
                          ? 'bg-primary text-white border-primary'
                          : 'bg-surface-container-high text-on-surface-variant border-transparent hover:text-primary'
                      }`}
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="text-xs font-bold text-on-surface-variant block mb-1">
                    Precio Venta (S/) *
                  </label>
                  <input
                    type="number"
                    step="0.5"
                    min="0"
                    required
                    value={price}
                    onChange={(e) => setPrice(Number(e.target.value))}
                    className="w-full bg-surface-container-low border border-surface-container-high rounded-xl p-3 text-xs font-bold text-primary focus:outline-none focus:ring-2 focus:ring-primary"
                  />
                </div>
                <div>
                  <label className="text-xs font-bold text-on-surface-variant block mb-1">
                    Stock Disponible (opcional)
                  </label>
                  <input
                    type="number"
                    min="0"
                    placeholder="Ej. 15"
                    value={stock}
                    onChange={(e) => setStock(e.target.value)}
                    className="w-full bg-surface-container-low border border-surface-container-high rounded-xl p-3 text-xs font-semibold text-on-surface focus:outline-none focus:ring-2 focus:ring-primary"
                  />
                </div>
              </div>

              <div>
                <label className="text-xs font-bold text-on-surface-variant block mb-1">
                  Categoría
                </label>
                <input
                  type="text"
                  placeholder="Ej. Podología / Antimicóticos"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="w-full bg-surface-container-low border border-surface-container-high rounded-xl p-3 text-xs font-semibold text-on-surface focus:outline-none focus:ring-2 focus:ring-primary"
                />
                <div className="flex flex-wrap gap-1.5 mt-1.5">
                  {CATEGORY_PRESETS.map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setCategory(cat)}
                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold transition-colors border ${
                        category === cat
                          ? 'bg-secondary text-white border-secondary'
                          : 'bg-surface-container-high text-on-surface-variant border-transparent hover:text-primary'
                      }`}
                    >
                      {cat}
                    </button>
                  ))}
                </div>
              </div>

              <button
                type="submit"
                disabled={isSaving}
                className="w-full py-3.5 rounded-xl bg-primary text-white font-bold text-xs shadow-md hover:bg-primary-container transition-all flex items-center justify-center gap-2 disabled:opacity-70"
              >
                <span className="material-symbols-outlined text-[18px]">save</span>
                <span>{editingProduct ? 'Guardar Cambios' : 'Guardar Producto'}</span>
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
