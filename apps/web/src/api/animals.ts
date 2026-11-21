import { animal, product, type AnimalInput, type ArrivalInput } from '@don-pancho/contract'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { arrayOf, authed } from './client'
import { invalidateProducts } from './products'

export const useAnimals = () =>
  useQuery({ queryKey: ['animals', 'list'], queryFn: () => authed('/animals', arrayOf(animal)) })

/** Guardar un animal o registrar una llegada: refresca animales y productos (la llegada cambia el stock de piezas). */
function useAnimalMutation<V>(fn: (v: V) => Promise<unknown>) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: fn,
    onSuccess: () => Promise.all([qc.invalidateQueries({ queryKey: ['animals'] }), invalidateProducts(qc)]),
  })
}

export const useCreateAnimal = () =>
  useAnimalMutation((body: AnimalInput) => authed('/animals', animal, { method: 'POST', body }))

export const useUpdateAnimal = () =>
  useAnimalMutation(({ id, ...body }: { id: number } & AnimalInput) =>
    authed(`/animals/${id}`, animal, { method: 'PUT', body }),
  )

export const useRegisterArrival = () =>
  useAnimalMutation(({ id, ...body }: { id: number } & ArrivalInput) =>
    authed(`/animals/${id}/arrivals`, arrayOf(product), { method: 'POST', body }),
  )
