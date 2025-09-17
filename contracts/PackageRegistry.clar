(define-constant ERR-NOT-AUTHORIZED u100)
(define-constant ERR-INVALID-HASH u101)
(define-constant ERR-DUPLICATE-PACKAGE u102)
(define-constant ERR-PACKAGE-NOT-FOUND u103)
(define-constant ERR-INVALID-DESCRIPTION u104)
(define-constant ERR-INVALID-REQUIREMENTS u105)
(define-constant ERR-INVALID-STATUS u106)
(define-constant ERR-INVALID-TIMESTAMP u107)
(define-constant ERR-INVALID-DELIVERY-FEE u108)
(define-constant ERR-INVALID-LOCATION u109)
(define-constant ERR-INVALID-MAX-WEIGHT u110)
(define-constant ERR-INVALID-AUTHORITY u111)
(define-constant ERR-AUTHORITY-NOT-SET u112)
(define-constant ERR-MAX-PACKAGES-EXCEEDED u113)
(define-constant ERR-INVALID-CURRENCY u114)
(define-constant ERR-INVALID-UPDATE-PARAM u115)

(define-data-var next-package-id uint u0)
(define-data-var max-packages uint u10000)
(define-data-var authority-contract (optional principal) none)
(define-data-var registration-fee uint u500)

(define-map packages
  { package-id: uint }
  {
    package-hash: (buff 32),
    sender: principal,
    description: (string-utf8 256),
    requirements: (string-utf8 512),
    registered-at: uint,
    status: (string-utf8 20),
    delivery-fee: uint,
    origin: (string-utf8 100),
    destination: (string-utf8 100),
    max-weight: uint,
    currency: (string-utf8 20)
  }
)

(define-map packages-by-hash
  { package-hash: (buff 32) }
  uint
)

(define-map package-updates
  { package-id: uint }
  {
    update-description: (string-utf8 256),
    update-requirements: (string-utf8 512),
    update-timestamp: uint,
    updater: principal
  }
)

(define-read-only (get-package (id uint))
  (map-get? packages { package-id: id })
)

(define-read-only (get-package-by-hash (package-hash (buff 32)))
  (match (map-get? packages-by-hash { package-hash: package-hash })
    id (map-get? packages { package-id: id })
    none
  )
)

(define-read-only (get-package-updates (id uint))
  (map-get? package-updates { package-id: id })
)

(define-read-only (is-package-registered (package-hash (buff 32)))
  (is-some (map-get? packages-by-hash { package-hash: package-hash }))
)

(define-private (validate-hash (package-hash (buff 32)))
  (if (> (len package-hash) u0)
      (ok true)
      (err ERR-INVALID-HASH))
)

(define-private (validate-description (description (string-utf8 256)))
  (if (and (> (len description) u0) (<= (len description) u256))
      (ok true)
      (err ERR-INVALID-DESCRIPTION))
)

(define-private (validate-requirements (requirements (string-utf8 512)))
  (if (<= (len requirements) u512)
      (ok true)
      (err ERR-INVALID-REQUIREMENTS))
)

(define-private (validate-status (status (string-utf8 20)))
  (if (or (is-eq status "pending") (is-eq status "active") (is-eq status "completed"))
      (ok true)
      (err ERR-INVALID-STATUS))
)

(define-private (validate-timestamp (ts uint))
  (if (>= ts block-height)
      (ok true)
      (err ERR-INVALID-TIMESTAMP))
)

(define-private (validate-delivery-fee (fee uint))
  (if (>= fee u0)
      (ok true)
      (err ERR-INVALID-DELIVERY-FEE))
)

(define-private (validate-location (loc (string-utf8 100)))
  (if (and (> (len loc) u0) (<= (len loc) u100))
      (ok true)
      (err ERR-INVALID-LOCATION))
)

(define-private (validate-max-weight (weight uint))
  (if (> weight u0)
      (ok true)
      (err ERR-INVALID-MAX-WEIGHT))
)

(define-private (validate-currency (cur (string-utf8 20)))
  (if (or (is-eq cur "STX") (is-eq cur "USD") (is-eq cur "BTC"))
      (ok true)
      (err ERR-INVALID-CURRENCY))
)

(define-private (validate-principal (p principal))
  (if (not (is-eq p 'SP000000000000000000002Q6VF78))
      (ok true)
      (err ERR-INVALID-AUTHORITY))
)

(define-public (set-authority-contract (contract-principal principal))
  (begin
    (try! (validate-principal contract-principal))
    (asserts! (is-none (var-get authority-contract)) (err ERR-AUTHORITY-NOT-SET))
    (var-set authority-contract (some contract-principal))
    (ok true)
  )
)

(define-public (set-registration-fee (new-fee uint))
  (begin
    (asserts! (>= new-fee u0) (err ERR-INVALID-UPDATE-PARAM))
    (asserts! (is-some (var-get authority-contract)) (err ERR-AUTHORITY-NOT-SET))
    (var-set registration-fee new-fee)
    (ok true)
  )
)

(define-public (register-package
  (package-hash (buff 32))
  (description (string-utf8 256))
  (requirements (string-utf8 512))
  (delivery-fee uint)
  (origin (string-utf8 100))
  (destination (string-utf8 100))
  (max-weight uint)
  (currency (string-utf8 20))
)
  (let (
      (package-id (var-get next-package-id))
      (authority (var-get authority-contract))
    )
    (asserts! (< package-id (var-get max-packages)) (err ERR-MAX-PACKAGES-EXCEEDED))
    (try! (validate-hash package-hash))
    (try! (validate-description description))
    (try! (validate-requirements requirements))
    (try! (validate-delivery-fee delivery-fee))
    (try! (validate-location origin))
    (try! (validate-location destination))
    (try! (validate-max-weight max-weight))
    (try! (validate-currency currency))
    (asserts! (is-none (map-get? packages-by-hash { package-hash: package-hash })) (err ERR-DUPLICATE-PACKAGE))
    (asserts! (is-some authority) (err ERR-AUTHORITY-NOT-SET))
    (try! (stx-transfer? (var-get registration-fee) tx-sender (unwrap! authority (err ERR-AUTHORITY-NOT-SET))))
    (map-set packages
      { package-id: package-id }
      {
        package-hash: package-hash,
        sender: tx-sender,
        description: description,
        requirements: requirements,
        registered-at: block-height,
        status: "pending",
        delivery-fee: delivery-fee,
        origin: origin,
        destination: destination,
        max-weight: max-weight,
        currency: currency
      }
    )
    (map-set packages-by-hash { package-hash: package-hash } package-id)
    (var-set next-package-id (+ package-id u1))
    (print { event: "package-registered", id: package-id })
    (ok package-id)
  )
)

(define-public (update-package
  (package-id uint)
  (update-description (string-utf8 256))
  (update-requirements (string-utf8 512))
)
  (let ((package (map-get? packages { package-id: package-id })))
    (match package
      p
      (begin
        (asserts! (is-eq (get sender p) tx-sender) (err ERR-NOT-AUTHORIZED))
        (try! (validate-description update-description))
        (try! (validate-requirements update-requirements))
        (map-set packages
          { package-id: package-id }
          {
            package-hash: (get package-hash p),
            sender: (get sender p),
            description: update-description,
            requirements: update-requirements,
            registered-at: (get registered-at p),
            status: (get status p),
            delivery-fee: (get delivery-fee p),
            origin: (get origin p),
            destination: (get destination p),
            max-weight: (get max-weight p),
            currency: (get currency p)
          }
        )
        (map-set package-updates
          { package-id: package-id }
          {
            update-description: update-description,
            update-requirements: update-requirements,
            update-timestamp: block-height,
            updater: tx-sender
          }
        )
        (print { event: "package-updated", id: package-id })
        (ok true)
      )
      (err ERR-PACKAGE-NOT-FOUND)
    )
  )
)

(define-public (update-package-status
  (package-id uint)
  (new-status (string-utf8 20))
)
  (let ((package (map-get? packages { package-id: package-id })))
    (match package
      p
      (begin
        (asserts! (is-eq (get sender p) tx-sender) (err ERR-NOT-AUTHORIZED))
        (try! (validate-status new-status))
        (map-set packages
          { package-id: package-id }
          {
            package-hash: (get package-hash p),
            sender: (get sender p),
            description: (get description p),
            requirements: (get requirements p),
            registered-at: (get registered-at p),
            status: new-status,
            delivery-fee: (get delivery-fee p),
            origin: (get origin p),
            destination: (get destination p),
            max-weight: (get max-weight p),
            currency: (get currency p)
          }
        )
        (print { event: "package-status-updated", id: package-id, status: new-status })
        (ok true)
      )
      (err ERR-PACKAGE-NOT-FOUND)
    )
  )
)

(define-public (get-package-count)
  (ok (var-get next-package-id))
)