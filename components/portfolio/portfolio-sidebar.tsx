'use client'

import { useState } from 'react'
import { usePortfolio } from '@/components/portfolio-provider'
import { cn } from '@/lib/cn'
import { Plus, Pencil, Trash2, Check, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'

type SidebarProps = {
  selectedId: string | null  // null = Overview
  onSelect: (id: string | null) => void
}

export function PortfolioSidebar({ selectedId, onSelect }: SidebarProps) {
  const { data, addPortfolio, renamePortfolio, deletePortfolio, blocked, error, setError } = usePortfolio()
  const [showCreate, setShowCreate] = useState(false)
  const [newName, setNewName] = useState('')
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editName, setEditName] = useState('')
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)

  const handleCreate = () => {
    if (!newName.trim()) return
    const p = addPortfolio(newName.trim())
    if (!p) return
    setNewName('')
    setShowCreate(false)
    onSelect(p.id)
  }

  const handleRename = () => {
    if (!editingId || !editName.trim()) return
    if (!renamePortfolio(editingId, editName.trim())) return
    setEditingId(null)
    setEditName('')
  }

  const handleDelete = () => {
    if (!confirmDeleteId) return
    if (!deletePortfolio(confirmDeleteId)) return
    if (selectedId === confirmDeleteId) onSelect(null)
    setConfirmDeleteId(null)
  }

  const sidebarContent = (
    <div className="flex flex-col h-full">
      {/* Overview button */}
      <div className="p-3">
        <button
          onClick={() => { onSelect(null); }}
          className={cn(
            'w-full text-left px-3 py-2.5 rounded-lg text-sm font-medium transition-colors',
            selectedId === null
              ? 'bg-primary/10 text-primary'
              : 'text-muted-foreground hover:bg-muted/50 hover:text-foreground'
          )}
          aria-current={selectedId === null ? 'page' : undefined}
        >
          <div className="flex items-center justify-between">
            <span>Overview</span>
          </div>
        </button>
      </div>

      {/* My Portfolios */}
      <div className="flex-1 overflow-y-auto px-3">
        <div className="flex items-center justify-between mb-2">
          <span className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
            My Portfolios ({data.portfolios.length})
          </span>
          <Button variant="ghost" size="icon" className="h-6 w-6" disabled={blocked} onClick={() => { setError(''); setShowCreate(true) }} aria-label="Create portfolio">
            <Plus className="h-3.5 w-3.5" />
          </Button>
        </div>

        {data.portfolios.length === 0 && (
          <p className="text-xs text-muted-foreground px-3 py-4 text-center">
            No portfolios yet. Create one to start tracking.
          </p>
        )}

        <div className="space-y-1">
          {editingId && error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          {data.portfolios.map(p => {
            const isSelected = selectedId === p.id
            const isEditing = editingId === p.id

            return (
              <div key={p.id}>
                {isEditing ? (
                  <div className="flex items-center gap-1 px-2 py-1.5">
                    <Input
                      aria-label="New portfolio name" maxLength={100} value={editName}
                      onChange={e => setEditName(e.target.value)}
                      className="h-7 text-xs flex-1"
                      autoFocus
                      onKeyDown={e => { if (e.key === 'Enter') handleRename(); if (e.key === 'Escape') setEditingId(null) }}
                    />
                    <Button size="icon" variant="ghost" className="h-6 w-6" onClick={handleRename} aria-label="Save rename">
                      <Check className="h-3 w-3" />
                    </Button>
                    <Button size="icon" variant="ghost" className="h-6 w-6" onClick={() => setEditingId(null)} aria-label="Cancel rename">
                      <X className="h-3 w-3" />
                    </Button>
                  </div>
                ) : (
                  <div className={cn('flex items-center gap-1 rounded-lg px-2 py-1', isSelected && 'bg-primary/10 text-primary')}>
                    <button className="flex items-center gap-2 min-w-0 flex-1 text-left py-2 text-sm" onClick={() => onSelect(p.id)} aria-current={isSelected ? 'page' : undefined}>
                      <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: p.color }} />
                      <span className="truncate">{p.name}</span>
                    </button>
                    <Button disabled={blocked} variant="ghost" size="icon" className="h-8 w-8" onClick={() => { setError(''); setEditingId(p.id); setEditName(p.name) }} aria-label={`Rename ${p.name}`}><Pencil className="h-3.5 w-3.5" /></Button>
                    <Button disabled={blocked} variant="ghost" size="icon" className="h-8 w-8" onClick={() => { setError(''); setConfirmDeleteId(p.id) }} aria-label={`Delete ${p.name}`}><Trash2 className="h-3.5 w-3.5" /></Button>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      </div>

      {/* Create portfolio dialog */}
      <Dialog open={showCreate} onOpenChange={setShowCreate}>
        <DialogContent>
          <DialogHeader><DialogTitle>Create Portfolio</DialogTitle></DialogHeader>
          <div className="space-y-3 py-2">
            <label className="space-y-1 text-sm">
              Portfolio name
              <Input
                maxLength={100} value={newName}
                onChange={e => setNewName(e.target.value)}
                placeholder="e.g. Long-Term Holdings"
                autoFocus
                onKeyDown={e => { if (e.key === 'Enter') handleCreate() }}
              />
            </label>
          </div>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowCreate(false)}>Cancel</Button>
            <Button onClick={handleCreate} disabled={!newName.trim()}>Create</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete confirmation dialog */}
      <Dialog open={confirmDeleteId !== null} onOpenChange={v => !v && setConfirmDeleteId(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>Delete Portfolio</DialogTitle></DialogHeader>
          <p className="text-sm text-muted-foreground py-2">
            This will permanently delete &ldquo;{data.portfolios.find(p => p.id === confirmDeleteId)?.name}&rdquo; and all its transactions. This cannot be undone.
          </p>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmDeleteId(null)}>Cancel</Button>
            <Button variant="destructive" onClick={handleDelete}>Delete</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )

  return sidebarContent
}
