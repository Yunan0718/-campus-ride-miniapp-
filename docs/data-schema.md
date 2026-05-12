# 数据结构约定（前后端联调用）

## rides

- `_id`: string
- `rideNo`: string（格式：`RYYYYMMDD-0001`，按自然日递增）
- `role`: `driver | passenger`
- `type`: `leave | return`
- `from`: string
- `to`: string
- `departAt`: `YYYY-MM-DD HH:mm`
- `contactType`: `phone | wechat`
- `contactValue`: string
- `seatsLeft`: number
- `note`: string
- `status`: `active | offline | deleted`
- `_openid`: string
- `createdAt`: number

## reports

- `_id`: string
- `rideId`: string
- `reason`: string
- `_openid`: string
- `createdAt`: number

## studentCerts

- `_id`: string
- `imageFileId`: string
- `status`: `pending | approved | rejected`
- `remark`: string
- `_openid`: string
- `createdAt`: number

## driverCerts

- `_id`: string
- `realName`: string
- `idCardFileId`: string（身份证图片 fileID）
- `driverLicenseNo`: string
- `driverLicenseFileId`: string
- `vehicleLicenseFileId`: string
- `status`: `pending | approved | rejected`
- `reviewNote`: string
- `_openid`: string
- `createdAt`: number
- `reviewedAt`: number
- `reviewerOpenid`: string

## 司机认证审核说明

- 当前采用「身份证 + 驾驶证 + 行驶证」图片材料人工审核。
- 不调用第三方实名接口。
