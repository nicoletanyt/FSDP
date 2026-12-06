import { useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import PageHeader from '@/components/shared/layout/PageHeader'
import RetryAlert from '@/components/shared/layout/RetryAlert'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { supabase } from '@/lib/supabase'
import type { StudentPromotion } from '@/lib/student-promotions'

const key = ['admin', 'student-promotions'] as const

export default function Promotions() {
  const client = useQueryClient()
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [passId, setPassId] = useState('adult-25')
  const [discount, setDiscount] = useState('10')
  const [startsOn, setStartsOn] = useState('')
  const [endsOn, setEndsOn] = useState('')
  const [message, setMessage] = useState('')
  const list = useQuery({
    queryKey: key,
    queryFn: async () => {
      const { data, error } = await supabase.from('student_promotions').select('*').order('starts_on', { ascending: false })
      if (error) throw error
      return data as StudentPromotion[]
    },
  })
  const save = useMutation({
    mutationFn: async (record: Record<string, unknown>) => {
      const { error } = await supabase.from('student_promotions').insert(record)
      if (error) throw error
    },
    onSuccess: () => {
      setMessage('Draft offer saved.')
      setName(''); setDescription(''); setStartsOn(''); setEndsOn('')
      void client.invalidateQueries({ queryKey: key })
    },
  })
  const publish = useMutation({
    mutationFn: async ({ id, published }: { id: string; published: boolean }) => {
      const { data, error } = await supabase.from('student_promotions').update({ published }).eq('id', id).select('id').single()
      if (error) throw error
      if (!data) throw new Error('Offer was not updated.')
    },
    onSuccess: () => {
      setMessage('Offer updated.')
      void client.invalidateQueries({ queryKey: key })
    },
  })
  const submit = (event: FormEvent) => {
    event.preventDefault()
    setMessage('')
    if (endsOn < startsOn) { setMessage('The end date must be on or after the start date.'); return }
    save.mutate({
      name: name.trim(), description: description.trim(), pass_id: passId,
      discount_percent: Number(discount), starts_on: startsOn, ends_on: endsOn,
      published: false,
    })
  }
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Singapore', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())

  return <div className="space-y-6">
    <PageHeader title="Promotions" />
    <p className="text-muted-foreground">Offers for adult or senior members. Existing student-member discounts cannot be combined with these offers.</p>
    <Card>
      <CardHeader><CardTitle>Create a draft offer</CardTitle></CardHeader>
      <CardContent>
        <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2"><Label htmlFor="offer-name">Name</Label><Input id="offer-name" required minLength={3} maxLength={100} value={name} onChange={e => setName(e.target.value)} /></div>
          <div className="space-y-2"><Label htmlFor="offer-pass">Class pass</Label>
            <select id="offer-pass" className="flex h-10 w-full rounded-md border bg-background px-3" value={passId} onChange={e => setPassId(e.target.value)}>
              <option value="adult-10">Adult 10-session pass</option>
              <option value="adult-25">Adult 25-session pass</option>
              <option value="adult-50">Adult 50-session pass</option>
            </select>
          </div>
          <div className="space-y-2 sm:col-span-2"><Label htmlFor="offer-description">Terms</Label><Input id="offer-description" value={description} onChange={e => setDescription(e.target.value)} /></div>
          <div className="space-y-2"><Label htmlFor="offer-discount">Discount (%)</Label><Input id="offer-discount" type="number" required min={1} max={50} value={discount} onChange={e => setDiscount(e.target.value)} /></div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-2"><Label htmlFor="offer-start">Starts</Label><Input id="offer-start" type="date" required value={startsOn} onChange={e => setStartsOn(e.target.value)} /></div>
            <div className="space-y-2"><Label htmlFor="offer-end">Ends</Label><Input id="offer-end" type="date" required value={endsOn} onChange={e => setEndsOn(e.target.value)} /></div>
          </div>
          <div className="sm:col-span-2"><Button disabled={save.isPending} type="submit">{save.isPending ? 'Saving…' : 'Save draft'}</Button></div>
        </form>
      </CardContent>
    </Card>
    {message && <p role="status" className="text-sm">{message}</p>}
    {(save.error || publish.error) && <p role="alert" className="text-sm text-destructive">{(save.error ?? publish.error)?.message}</p>}
    {list.isPending ? <p>Loading offers…</p> : list.isError
      ? <RetryAlert message={list.error.message} onRetry={() => void list.refetch()} />
      : <section aria-label="Offers" className="space-y-3">
        {list.data.length === 0 && <p className="text-muted-foreground">No offers yet.</p>}
        {list.data.map(offer => <Card key={offer.id} className="gap-2 p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1">
              <h2 className="font-semibold">{offer.name}</h2>
              <p className="text-muted-foreground">{offer.discount_percent}% off {offer.pass_id} · {offer.starts_on}–{offer.ends_on}</p>
              {offer.description && <p>{offer.description}</p>}
              <p className="text-xs text-muted-foreground">{offer.published ? offer.ends_on < today ? 'Expired' : offer.starts_on > today ? 'Scheduled' : 'Published' : 'Draft / paused'}</p>
            </div>
            <Button type="button" variant="outline" disabled={publish.isPending || (offer.published === false && offer.ends_on < today)}
              onClick={() => { setMessage(''); publish.mutate({ id: offer.id, published: !offer.published }) }}>
              {offer.published ? 'Pause' : 'Publish'}
            </Button>
          </div>
        </Card>)}
      </section>}
  </div>
}
