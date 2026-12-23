'use client';

import { useState, useEffect, useMemo } from 'react';
import Image from '@/components/ui/StoreImage';
import { useToast } from '@/components/ui/Toast';
import { Folder, Plus, Edit2, Trash2, X, Check, ChevronDown, RefreshCw } from 'lucide-react';
import ImageUpload from '@/components/ui/ImageUpload';
import FieldError from '@/components/ui/FieldError';
import { categorySchema } from '@/lib/validations';
import { flattenZodErrors } from '@/lib/zod-utils';

import useAdminCategories from '@/hooks/useAdminCategories';

export default function AdminCategoriesPage() {
  const toast = useToast();
  const {
    categories,
    isLoading: loading,
    isFetching,
    isError,
    error,
    refetch,
    saveCategory,
    isSaving: saving,
    deleteCategory,
  } = useAdminCategories();
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState({ name: '', slug: '', imageUrl: '', parentIds: [], sortOrder: 0 });
  const [errors, setErrors] = useState({});
  const [parentDropdownOpen, setParentDropdownOpen] = useState(false);

  function startEdit(cat) {
    setEditingId(cat.id);
    setForm({
      name: cat.name,
      slug: cat.slug,
      imageUrl: cat.imageUrl || '',
      parentIds: Array.isArray(cat.parentIds) ? cat.parentIds : [],
      sortOrder: cat.sortOrder ?? cat.sort_order ?? 0,
    });
    setErrors({});
    setShowForm(true);
  }

  function resetForm() {
    setEditingId(null);
    setForm({ name: '', slug: '', imageUrl: '', parentIds: [], sortOrder: 0 });
    setErrors({});
    setShowForm(false);
    setParentDropdownOpen(false);
  }

  function handleNameChange(name) {
    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
    setForm((prev) => ({ ...prev, name, slug }));
    if (errors.name || errors.slug) {
      setErrors((prev) => ({ ...prev, name: null, slug: null }));
    }
  }

  function toggleParentId(id) {
    setForm((prev) => {
      const current = prev.parentIds || [];
      const updated = current.includes(id)
        ? current.filter((item) => item !== id)
        : [...current, id];
      return { ...prev, parentIds: updated };
    });
  }

  async function handleSubmit(e) {
    e.preventDefault();
    const parsedSort = form.sortOrder === '' ? 0 : (parseInt(form.sortOrder, 10) || 0);
    const payload = {
      ...form,
      imageUrl: form.imageUrl?.trim() || null,
      sortOrder: parsedSort,
      parentIds: form.parentIds || [],
    };
    const validation = categorySchema.safeParse(payload);
    if (!validation.success) {
      const fieldErrors = flattenZodErrors(validation.error);
      setErrors(fieldErrors);
      toast.error(validation.error.issues?.[0]?.message || 'Please fix category errors');
      return;
    }
    setErrors({});
    try {
      await saveCategory({ id: editingId, payload });
      resetForm();
    } catch (err) {
      if (err.errors) setErrors(err.errors);
    }
  }

  async function handleDelete(id, name) {
    if (!confirm(`Delete "${name}"?`)) return;
    try {
      await deleteCategory(id);
    } catch {}
  }

  const sortedCategories = useMemo(() => {
    return [...categories].sort((a, b) => {
      const rankA = (a.sortOrder ?? a.sort_order ?? 0) > 0 ? (a.sortOrder ?? a.sort_order) : 999999;
      const rankB = (b.sortOrder ?? b.sort_order ?? 0) > 0 ? (b.sortOrder ?? b.sort_order) : 999999;
      if (rankA !== rankB) return rankA - rankB;
      return (a.name || '').localeCompare(b.name || '');
    });
  }, [categories]);

  const availableParents = categories.filter((c) => c.id !== editingId);

  return (
    <div className="space-y-4">
      {/* Top Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-base font-bold text-warm-900">Category Management</h1>
          <p className="text-[11px] text-warm-500">Organize store products into logical groups with multi-parent support</p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => refetch()}
            disabled={isFetching}
            className="p-1.5 border border-warm-200 text-warm-600 hover:text-warm-900 hover:bg-warm-50 rounded-md transition-colors disabled:opacity-50"
            title="Refresh categories list"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isFetching ? 'animate-spin' : ''}`} />
          </button>
          <button
            onClick={() => {
              resetForm();
              setShowForm(true);
            }}
            className="flex items-center gap-1.5 px-3 py-1.5 bg-warm-900 text-white text-[11px] font-semibold rounded-md hover:bg-warm-800 transition-all shadow-xs"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Category</span>
          </button>
        </div>
      </div>

      {/* Centered Structured Category Modal Form */}
      {showForm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-xs">
          <form
            onSubmit={handleSubmit}
            className="w-full max-w-md bg-white border border-warm-200 rounded-md shadow-xl p-4 space-y-3 animate-fadeIn"
          >
            <div className="flex items-center justify-between border-b border-warm-100 pb-2">
              <h3 className="font-bold text-warm-900 text-[13px]">
                {editingId ? 'Edit Category' : 'Create New Category'}
              </h3>
              <button
                type="button"
                onClick={resetForm}
                className="p-1 text-warm-400 hover:text-warm-900 rounded-md"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-[10px] font-semibold text-warm-700 mb-1">
                  Category Name *
                </label>
                <input
                  type="text"
                  value={form.name}
                  onChange={(e) => handleNameChange(e.target.value)}
                  placeholder="e.g. Footwear"
                  className={`w-full px-2.5 py-1.5 bg-white border rounded-md text-[11px] text-warm-900 focus:outline-none ${
                    errors.name ? 'border-red-500' : 'border-warm-200 focus:border-brand-600'
                  }`}
                />
                <FieldError message={errors.name} />
              </div>

              <div>
                <label className="block text-[10px] font-semibold text-warm-700 mb-1">
                  URL Slug *
                </label>
                <input
                  type="text"
                  value={form.slug}
                  onChange={(e) => setForm({ ...form, slug: e.target.value })}
                  placeholder="footwear"
                  className={`w-full px-2.5 py-1.5 bg-white border rounded-md text-[11px] text-warm-900 font-mono focus:outline-none ${
                    errors.slug ? 'border-red-500' : 'border-warm-200 focus:border-brand-600'
                  }`}
                />
                <FieldError message={errors.slug} />
              </div>

              <div>
                <label className="block text-[10px] font-semibold text-warm-700 mb-1">
                  Sort Order (1 = Top / First, 2 = Second, 0 = Default)
                </label>
                <input
                  type="number"
                  min="0"
                  value={form.sortOrder === '' ? '' : (form.sortOrder ?? 0)}
                  onChange={(e) => setForm({ ...form, sortOrder: e.target.value })}
                  placeholder="e.g. 1, 2, 3..."
                  className="w-full px-2.5 py-1.5 bg-white border border-warm-200 rounded-md text-[11px] text-warm-900 focus:outline-none focus:border-brand-600"
                />
                <FieldError message={errors.sortOrder} />
              </div>
            </div>

            {/* Multi-Select Parent Categories */}
            <div className="relative">
              <label className="block text-[10px] font-semibold text-warm-700 mb-1">
                Parent Categories (Select zero, one, or multiple)
              </label>
              
              <button
                type="button"
                onClick={() => setParentDropdownOpen(!parentDropdownOpen)}
                className="w-full px-2.5 py-1.5 bg-white border border-warm-200 rounded-md text-[11px] text-warm-900 flex items-center justify-between text-left focus:outline-none focus:border-brand-600"
              >
                <span className="truncate">
                  {form.parentIds.length === 0
                    ? 'No Parents (Top-level Category)'
                    : `${form.parentIds.length} Parent${form.parentIds.length > 1 ? 's' : ''} Selected`}
                </span>
                <ChevronDown className={`w-3.5 h-3.5 text-warm-400 transition-transform ${parentDropdownOpen ? 'rotate-180' : ''}`} />
              </button>

              {/* Selected Parent Badges */}
              {form.parentIds.length > 0 && (
                <div className="flex flex-wrap gap-1 mt-1.5">
                  {form.parentIds.map((pId) => {
                    const pCat = categories.find((c) => c.id === pId);
                    return (
                      <span
                        key={pId}
                        className="inline-flex items-center gap-1 px-2 py-0.5 bg-warm-100 text-warm-800 rounded-md text-[10px] font-medium"
                      >
                        {pCat?.name || pId}
                        <button
                          type="button"
                          onClick={() => toggleParentId(pId)}
                          className="text-warm-400 hover:text-warm-900"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </span>
                    );
                  })}
                </div>
              )}

              {parentDropdownOpen && (
                <div className="absolute left-0 right-0 top-full mt-1 max-h-48 overflow-y-auto bg-white border border-warm-200 rounded-md shadow-lg z-20 p-2 space-y-1">
                  {availableParents.length === 0 ? (
                    <div className="p-2 text-center text-warm-400 text-[10px]">No other categories available</div>
                  ) : (
                    availableParents.map((c) => {
                      const isChecked = form.parentIds.includes(c.id);
                      return (
                        <label
                          key={c.id}
                          className="flex items-center gap-2 px-2 py-1 hover:bg-warm-50 rounded-md cursor-pointer text-[11px] select-none"
                        >
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={() => toggleParentId(c.id)}
                            className="accent-warm-900 w-3.5 h-3.5 rounded"
                          />
                          <span className="font-medium text-warm-800">{c.name}</span>
                        </label>
                      );
                    })
                  )}
                </div>
              )}
            </div>

            <div>
              <ImageUpload
                uploadType="category-image"
                value={form.imageUrl ? [form.imageUrl] : []}
                onChange={(urls) => setForm({ ...form, imageUrl: Array.isArray(urls) ? urls[0] || '' : urls })}
                multiple={false}
                label="Category Cover Image"
              />
            </div>

            <div className="flex justify-end gap-2 pt-1.5 border-t border-warm-100">
              <button
                type="button"
                onClick={resetForm}
                className="px-3 py-1.5 border border-warm-200 text-warm-700 text-[11px] font-semibold rounded-md hover:bg-warm-50 transition-colors"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-3.5 py-1.5 bg-warm-900 text-white text-[11px] font-semibold rounded-md hover:bg-warm-800 transition-all flex items-center gap-1.5 disabled:opacity-60"
              >
                {saving ? (
                  <div className="w-3 h-3 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                ) : (
                  <Check className="w-3.5 h-3.5" />
                )}
                <span>{editingId ? 'Update Category' : 'Save Category'}</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Category List Table */}
      <div className="bg-white rounded-md border border-warm-200 overflow-x-auto shadow-xs">
        <table className="w-full text-[11px]">
          <thead>
            <tr className="bg-warm-50/80 text-warm-600 text-[10px] font-semibold border-b border-warm-200">
              <th className="px-3 py-2 text-left">Category</th>
              <th className="px-3 py-2 text-left">Slug</th>
              <th className="px-3 py-2 text-left">Parent Categories</th>
              <th className="px-3 py-2 text-center">Sort Order</th>
              <th className="px-3 py-2 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-warm-100">
            {loading ? (
              <tr>
                <td colSpan={5} className="px-3 py-6 text-center text-warm-400">
                  <div className="flex items-center justify-center gap-2">
                    <div className="w-3.5 h-3.5 border-2 border-warm-400 border-t-transparent rounded-full animate-spin" />
                    <span>Loading categories...</span>
                  </div>
                </td>
              </tr>
            ) : isError ? (
              <tr>
                <td colSpan={5} className="px-3 py-6 text-center">
                  <div className="flex flex-col items-center gap-2 text-red-600">
                    <span className="text-xs font-semibold">Failed to load categories: {error?.message || 'Network error'}</span>
                    <button
                      type="button"
                      onClick={() => refetch()}
                      className="px-3 py-1 bg-warm-100 hover:bg-warm-200 text-warm-900 rounded-md text-xs font-medium cursor-pointer transition-colors"
                    >
                      Retry Loading
                    </button>
                  </div>
                </td>
              </tr>
            ) : sortedCategories.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-3 py-6 text-center text-warm-400">
                  No categories found. Click &quot;Add Category&quot; to create one.
                </td>
              </tr>
            ) : (
              sortedCategories.map((c) => {
                const parentNames = (c.parentIds || [])
                  .map((pId) => categories.find((p) => p.id === pId)?.name)
                  .filter(Boolean);

                return (
                  <tr key={c.id} className="hover:bg-warm-50/50 transition-colors">
                    <td className="px-3 py-2">
                      <div className="flex items-center gap-2">
                        {c.imageUrl ? (
                          <div className="relative w-7 h-7 rounded-md overflow-hidden border border-warm-200 shrink-0">
                            <Image src={c.imageUrl} alt={c.name} fill className="object-cover" sizes="28px" />
                          </div>
                        ) : (
                          <div className="w-7 h-7 bg-warm-100 rounded-md flex items-center justify-center text-warm-500 shrink-0">
                            <Folder className="w-3.5 h-3.5" />
                          </div>
                        )}
                        <span className="font-semibold text-warm-900">{c.name}</span>
                      </div>
                    </td>
                    <td className="px-3 py-2 text-warm-500 font-mono text-[10px]">{c.slug}</td>
                    <td className="px-3 py-2 text-warm-600">
                      {parentNames.length > 0 ? (
                        <div className="flex flex-wrap gap-1">
                          {parentNames.map((name, i) => (
                            <span key={i} className="px-1.5 py-0.5 bg-warm-100 text-warm-800 rounded text-[10px] font-medium">
                              {name}
                            </span>
                          ))}
                        </div>
                      ) : (
                        <span className="text-warm-400 text-[10px]">Top-level (Root)</span>
                      )}
                    </td>
                    <td className="px-3 py-2 text-center">
                      <span className={`inline-block px-2 py-0.5 rounded font-mono text-[10px] font-semibold ${
                        (c.sortOrder ?? c.sort_order ?? 0) > 0
                          ? 'bg-amber-50 text-amber-800 border border-amber-200'
                          : 'bg-warm-100 text-warm-500'
                      }`}>
                        {(c.sortOrder ?? c.sort_order ?? 0) > 0
                          ? `#${c.sortOrder ?? c.sort_order}`
                          : '0 (Default)'}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-right">
                      <div className="flex items-center justify-end gap-1">
                        <button
                          onClick={() => startEdit(c)}
                          className="p-1 text-warm-500 hover:text-brand-600 hover:bg-brand-50 rounded-md transition-colors"
                          title="Edit category"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => handleDelete(c.id, c.name)}
                          className="p-1 text-warm-500 hover:text-red-600 hover:bg-red-50 rounded-md transition-colors"
                          title="Delete category"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}